// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The tools, as agents are told about them.
//!
//! An agent is shown the few a design needs: each tool in its list is read again at every step it takes.
//! `find_tools` finds the others and `run_tool` runs them.
use serde_json::{Value, json};
use std::sync::LazyLock;

pub const FIND: &str = "find_tools";
pub const RUN: &str = "run_tool";

pub struct Tool {
    pub name: &'static str,
    pub about: &'static str,
    /// Its input, as `find_tools` writes it: `id html? done:yes?`.
    /// In the order a model writes them: where HTML goes is known before it comes, to draw it meanwhile.
    pub takes: &'static str,
    /// What undo calls it; `""` when it changes nothing in the document.
    pub step: &'static str,
}

/// Asks the person: the window answers it itself, in the chat.
/// Not `ask_user`: Gemini CLI has a tool of that name, and hides those of others when an app runs it.
pub const ASK: &str = "ask_person";
/// Gives tasks to other agents, by the window too.
pub const SHARE: &str = "share_work";
/// What a reviewer found: the window pins it on the canvas.
pub const REVIEW: &str = "leave_review";

/// The site open in Build: an agent of another app that asks for it works there from then on.
pub const SITE: &str = "get_site";
/// Those about a site made elsewhere: the window runs them, for it holds the site.
pub const SITES: &[&str] = &[SITE, "open_site_page", "bind_to_data", "style_whole_site", "get_site_contents", "get_site_changes", "drop_site_changes", "create_site_page", "review_site_changes"];

/// A design becomes a project of code in a folder of the person: by the window too, which asks them where.
pub const PROJECT: &str = "make_project";

/// Who reads the list.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Reader {
    /// An agent of another app.
    Other,
    /// One of the app's own chat, which can ask the person.
    Chat,
    /// One that only looks, and says what it thinks.
    Reviewer,
}

/// The ones an agent has in its list.
pub const LISTED: &[&str] = &["write_html", "edit_html", "batch_update", "get_screenshot", "get_selection", "find_nodes", "get_page_tree", "get_html", "clone_node", "delete_node", "set_variable", "get_design_guide", SITE, FIND, RUN];
/// The same in a conversation about a site made elsewhere: what a site has no place for is not offered.
const ON_A_SITE: &[&str] = &["batch_update", "write_html", "edit_html", "find_nodes", "get_html", "get_page_tree", "get_screenshot", "get_selection", "clone_node", "reparent_node", "delete_node", SITE, "open_site_page", "bind_to_data", "style_whole_site", "get_site_contents", "get_site_changes", "drop_site_changes", "create_site_page", "review_site_changes", FIND, RUN];

/// What each input is, for the schemas. One word means one thing in every tool.
fn input(name: &str) -> Value {
    let text = |s: &str| if s.is_empty() { json!({ "type": "string" }) } else { json!({ "type": "string", "description": s }) };
    let number = json!({ "type": "number" });
    match name {
        "html" => text("Elements with inline styles and <style>"),
        "parent_id" => text("Write inside this layer: id or name"),
        "replace_id" => text("Give this layer new HTML; it keeps its id"),
        "insert_index" | "index" | "depth" | "limit" | "x" | "y" => number,
        "done" => json!({ "type": "boolean", "description": "The last write: answers with a picture and problems" }),
        "find" => text("Exact, there once"),
        "id" => text("Layer id"),
        "ids" | "node_ids" => json!({ "type": "array", "items": { "type": "string" } }),
        "how" => json!({ "type": "string", "enum": ["group", "ungroup", "frame", "align-left", "align-center", "align-right", "align-top", "align-middle", "align-bottom", "distribute-x", "distribute-y", "tidy", "front", "forward", "backward", "back", "unite", "subtract", "intersect", "exclude", "flatten", "outline-stroke", "mask"] }),
        "as" => json!({ "type": "string", "enum": ["react", "tailwind", "html", "css", "svg"] }),
        "format" => text("png without it"),
        "scale" => json!({ "type": "number", "description": "Of pictures and films; 2 for pictures without it" }),
        "address" => text("https://…"),
        "library" => text("Its name, when several have such a component"),
        "mode" => text("Dark: made when it is new"),
        "tokens" => text("The JSON of the file"),
        "names" => json!({ "type": "array", "items": { "type": "string" } }),
        "keep" => json!({ "type": "boolean", "description": "Variables that are here already keep their values" }),
        "resolved" | "resolve" | "large" | "as_tokens" | "copy" => json!({ "type": "boolean" }),
        "css" => text("color, or color: #fff"),
        "styles" => json!({ "type": "object", "description": "CSS declarations; \"\" removes one", "additionalProperties": { "type": ["string", "number"] } }),
        "arguments" => json!({ "type": "object" }),
        "variables" => json!({ "type": "object", "description": "{\"accent\": \"#1f5eff\", \"space-2\": \"16px\"}", "additionalProperties": { "type": ["string", "number"] } }),
        "operations" => json!({ "type": "array", "items": { "type": "object", "properties": {
            "id": { "type": "string" }, "ids": { "type": "array", "items": { "type": "string" } },
            "styles": { "type": "object", "description": "{\"font-size\": \"18px\"}; \"\" removes" },
            "text": { "type": "string" }, "name": { "type": "string" }, "classes": { "type": "string" },
            "attributes": { "type": "object" }, "visible": { "type": "boolean" }, "locked": { "type": "boolean" }, "x": { "type": "number" }, "y": { "type": "number" }
        } } }),
        "code" => text("export default function Button({ label = \"Send\", size = \"md\" }) { return <Frame>…</Frame> }"),
        "instances" => json!({ "type": "array", "items": { "type": "object", "properties": {
            "id": { "type": "string", "description": "The component, or an instance to change" }, "values": { "type": "object", "description": "By setting: { \"label\": \"Send\" }" },
            "parent_id": { "type": "string" }, "insert_index": { "type": "number" }, "name": { "type": "string" }, "x": { "type": "number" }, "y": { "type": "number" }
        }, "required": ["id"] } }),
        "sections" => json!({ "type": "array", "items": { "type": "object", "properties": { "name": { "type": "string" }, "height": { "type": "number" } }, "required": ["name", "height"] } }),
        "links" => json!({ "type": "array", "items": { "type": "object", "properties": { "from": { "type": "string" }, "to": { "type": "string" }, "label": { "type": "string", "description": "What leads there, in a few words: Sign in" } }, "required": ["from", "to"] } }),
        "site" => json!({ "type": "object", "properties": { "name": { "type": "string" }, "address": { "type": "string", "description": "Only the one the person gave" }, "language": { "type": "string", "description": "fr, pt-BR" }, "icon": { "type": "string", "description": "A layer's id: a square one, read at 16 pixels" } } }),
        "pages" => json!({ "type": "array", "items": { "type": "object", "properties": { "id": { "type": "string", "description": "The screen" }, "title": { "type": "string", "description": "What this page is, then the site's name; 60 characters at most" }, "description": { "type": "string", "description": "Why open it, from what the page says; 155 characters at most" }, "image": { "type": "string", "description": "The id of the layer shown with a shared link, 1200 × 630" } }, "required": ["id"] } }),
        "replace" => json!({ "type": "boolean", "description": "These instead of all the arrows of the page" }),
        "prompt" => text("What to draw: subject, style, light, colors; no words in it unless asked"),
        "include_resolved" => json!({ "type": "boolean", "description": "Resolved ones too" }),
        "thread_id" => text("The comment's id"),
        "status" => json!({ "type": "string", "enum": ["ready", "completed", "draft"] }),
        "shape" => json!({ "type": "string", "enum": ["1:1", "4:3", "3:4", "16:9", "9:16"] }),
        "preset" => json!({ "type": "string", "enum": ["appear", "slide", "zoom", "blur", "rotate", "cascade", "marquee", "parallax"] }),
        "keys" => json!({ "type": "object", "description": "By property: {\"opacity\": \"0ms 0 out, 600ms 1\", \"position\": \"0ms 0 40 spring 0.4, 600ms 0 0\"}. Position is from its place; also scale, rotation, tilt (x y), blur, fill, ink, size, radius, shadow, spacing, draw (0 to 1). \"\" stills one", "additionalProperties": { "type": "string" } }),
        "ease" => text("For all its keys: even, in, out, both, spring 0.5, bounce, steps 4, hold or cubic-bezier()"),
        "state" => json!({ "type": "object", "description": "New variables they set or read, with what each starts at: {\"count\": 0, \"open\": false}" }),
        "interactions" => json!({ "type": "object", "description": "By layer id, a line for each: {\"2:4\": [\"click: go 3:1 slide-in left 300ms out\"], \"2:5\": [\"hover: play 2:9\"]}. Others: get_design_guide interactions", "additionalProperties": { "type": "array", "items": { "type": "string" } } }),
        "start" | "duration" => json!({ "type": "number", "description": "In ms" }),
        "stagger" => json!({ "type": "number", "description": "ms from one layer of ids to the next" }),
        "repeat" => text("once, loop, 3; loop back: every other turn goes back"),
        "remove" => json!({ "type": "boolean" }),
        "query" => text("A few words, in English for photos"),
        "number" => json!({ "type": "number", "description": "Another photo than the first, by its number in the last answer" }),
        "example_ids" => json!({ "type": "array", "description": "Up to 4 layers with a picture the new one is drawn after", "items": { "type": "string" } }),
        "icons" => json!({ "type": "array", "description": "Up to 12: words (\"shopping cart\") or names (\"lucide:house\")", "items": { "type": "string" } }),
        "set" => text("An Iconify set for them all; lucide without it"),
        "brief" => json!({ "type": "object", "properties": { "audience": { "type": "string" }, "problem": { "type": "string" }, "goal": { "type": "string" } } }),
        "add_rules" => json!({ "type": "array", "description": "One line each", "items": { "type": "string" } }),
        "decision" => json!({ "type": "object", "properties": { "title": { "type": "string" }, "chosen": { "type": "string" }, "rejected": { "type": "array", "items": { "type": "string" } }, "why": { "type": "string" }, "node_ids": { "type": "array", "items": { "type": "string" } } }, "required": ["title", "chosen"] }),
        "component_usage" => json!({ "type": "object", "properties": { "component_id": { "type": "string" }, "when": { "type": "string" }, "avoid": { "type": "string" }, "accessibility": { "type": "string" } }, "required": ["component_id"] }),
        "size" => json!({ "type": "string", "enum": ["desktop", "tablet", "phone"], "description": "Styles changed on tablet or phone hold there only" }),
        "field" => text("One it can show; \"none\" for words of its own"),
        "colors" => json!({ "type": "object", "description": "By the site's names: {\"Accent\": \"#1f5eff\"}", "additionalProperties": { "type": "string" } }),
        "list" => text("Which list, by id or name"),
        "content" => text("One content, by its id"),
        "numbers" => json!({ "type": "array", "items": { "type": "number" } }),
        "topic" => json!({ "type": "string", "enum": crate::guide::TOPICS }),
        _ => text(""),
    }
}

pub fn tools() -> &'static [Tool] {
    const fn t(name: &'static str, takes: &'static str, step: &'static str, about: &'static str) -> Tool {
        Tool { name, about, takes, step }
    }
    const ALL: &[Tool] = &[
        t("write_html", "name? parent_id? replace_id? insert_index? x? y? html done?", "Write HTML", "Draw: HTML and CSS become editable layers. Without parent_id or replace_id each top element is a new frame, beside the others. Answers the ids of what is named."),
        t("edit_html", "id find replace", "Edit HTML", "Replace a piece of a layer's HTML, copied exactly from get_html. The layers that stay keep their ids."),
        t("batch_update", "operations", "Change layers", "Change looks, words, names, classes, attributes or places of many layers in one step, all or nothing."),
        t("get_screenshot", "id? large?", "", "See a layer or, without id, the frames of the page. Not needed after done: true."),
        t("check_design", "id?", "", "What is wrong in a layer or, without id, in the frames of the page, without a picture: contrast, small text or targets, text that is cut or overlaps, colors and sizes outside the system, missing names."),
        t("get_selection", "", "", "What the person has selected: what \"this\" means."),
        t("find_nodes", "name? text? tag? class? css? within? limit?", "", "Find layers by name or words, in any order, on the open page, then the others; filters add up. Cheaper than get_page_tree."),
        t("get_page_tree", "root_id? depth? limit?", "", "The layers of the page or of one layer: id, name, tag, size, words."),
        t("get_html", "id", "", "A layer's HTML and the classes it uses, for edit_html. Its exact name does for id: no need to find it first."),
        t("clone_node", "id name? parent_id? x? y?", "Copy layer", "Copy a layer with all it holds: beside it, or in parent_id. Quickest for a variant of a screen."),
        t("delete_node", "ids", "Delete", "Delete layers."),
        t("set_variable", "variables mode?", "Change variables", "Create or change the document's CSS variables, all at once. Everything that uses them follows. mode: \"Dark\" gives their values there only."),
        t("get_design_guide", "topic?", "", "More on designing here, and the document's state. Not needed for a usual screen."),
        t(FIND, "query", "", "Find other tools: one layer, pages, documents, classes, variables, view, undo, comments, frames to build, site maps, motion, clicks, search titles, websites, code for Build, brief, icons, photos, images, fonts, libraries, code, exports, aligning, checks."),
        t(RUN, "name arguments?", "", "Run a tool that find_tools found."),
        t("get_node", "id", "", "One layer: place, size, parent, attributes and style."),
        t("reparent_node", "id parent_id index?", "Move layer", "Move a layer into another, or to another place among its siblings."),
        t("update_css_class", "name styles", "Change class", "Create a class or change its declarations: every layer that has it follows."),
        t("get_css_classes", "", "", "List the document's CSS classes with their declarations and how many layers use them."),
        t("list_variables", "as_tokens?", "", "List the document's variables: colors, sizes, tokens, and what they are worth in each mode or theme. as_tokens: true gives a tokens.json."),
        t("delete_variables", "names", "Delete variables", "Delete variables. What used them keeps the value it showed."),
        t("import_tokens", "tokens keep?", "Import variables", "Bring in the design tokens of a file: a tokens.json (W3C, Tokens Studio) becomes variables, with their modes."),
        t("list_pages", "", "", "List the pages of the document."),
        t("create_page", "name", "Add page", "Add an empty page and open it."),
        t("change_page", "page name? index? copy? remove?", "Change page", "Rename a page, move it among the others, copy it with all it holds, or delete it."),
        t("switch_page", "page", "", "Open another page, by id or name."),
        t("select_nodes", "ids", "", "Select layers, for the person to see which ones."),
        t("viewport_zoom_to_fit", "ids?", "", "Bring layers, or the whole page, into view: zoom, scroll, show."),
        t("undo", "", "", "Take back your last change; never one of the person's."),
        t("redo", "", "", "Do again what your undo took back."),
        t("generate_image", "prompt shape? name? parent_id? replace_id? example_ids?", "Generate image", "Have a service draw a picture or photo from words, into the document: in parent_id, or in the place of the layer replace_id. It costs the person money: only when they want pictures. Takes up to a minute."),
        t("generate_svg", "prompt name? parent_id? replace_id?", "Generate SVG", "The same for a drawing or logo made of shapes. Simple icons you write yourself, as <svg>."),
        t("vectorize_image", "id", "Vectorize image", "Turn a picture of the document into SVG shapes, in its place. It costs the person money."),
        t("find_photo", "query shape? number? name? parent_id? replace_id?", "Add a photo", "Find a stock photo and put it in the document: in parent_id, or in the place of the layer replace_id. Free, with the person's own Pexels or Unsplash key."),
        t("find_icons", "icons set?", "", "Get icons as <svg>, to paste in your HTML: all those of a screen in one call, before you write it."),
        t("get_components", "id?", "", "The components of the document and their settings; with an id, the code of one. Before you draw a button or a card, when there are some."),
        t("write_component", "id? code? find? replace? x? y?", "Write component", "Create a component as code: a function whose parameters are its settings (how: get_design_guide components). With id, change one, whole or by find and replace; with only a layer's id, make it one."),
        t("use_component", "instances", "Use component", "Put instances of components in the design with their values, or change the values of some that are there."),
        t("get_project_memory", "", "", "Read what the person wrote of this project: the brief, the rules, what was decided, the references, how components are used. Before a design, when there is some."),
        t("update_project_memory", "brief? add_rules? decision? component_usage?", "Note in the project", "Keep in the project what the person told you that must last beyond this design: who it is for, a rule, a choice they made. Only what they said, never your own ideas."),
        t("get_comments", "include_resolved?", "", "Read what is written on the design: comments pinned on layers, notes for developers with the values they point at, distances to keep. What waits for an agent is yours once you read it: do it, then reply_to_comment."),
        t("reply_to_comment", "thread_id text resolve?", "", "Answer a comment, where the person reads it: what you changed, or what you must know first. resolve: true closes it too: only when the person wants that."),
        t("resolve_comment", "thread_id resolved?", "", "Close a comment once what it asks is done; resolved: false opens it again."),
        t("add_comment", "id text", "", "Pin a comment on a layer: what is off there, what the person must decide. It changes nothing in the design."),
        t("get_frame_reviews", "", "", "Which frames people marked ready to build, which changed since, which are built. Before you make a design in code: build what is ready."),
        t("set_frame_review", "id status", "Change dev status", "Say that a frame or a section is ready to build, completed or a draft. Only when the person asks: to approve is theirs."),
        t("link_screens", "links replace?", "Link screens", "Draw arrows from screen to screen on the canvas, a site map or a user flow: which page leads to which. Notes only: no prototype link, never exported."),
        t("get_screen_links", "", "", "The arrows between the screens of the page, their site map: from, to, label."),
        t("get_launch_details", "", "", "What the site says of itself in search results, shared links and browser tabs: its name, address, language and icon; the title, description and sharing image of each screen."),
        t("set_launch_details", "site? pages?", "Change launch details", "Write those, in the language of the page. What you leave out stays; \"\" removes. Website exports write them in their code."),
        t("animate_layers", "ids preset? keys? ease? start? duration? stagger? repeat? remove?", "Animate layers", "Change how layers move: later, longer, one after the other, softer, in a loop. New animations you write as CSS in your HTML. Keys replace those of the same property only. Answers what is set."),
        t("get_animations", "id?", "", "Read how the layers of a screen or of the page move, on its timeline, in the words animate_layers takes."),
        t("set_interactions", "state? interactions", "Set interactions", "Make a prototype work: what layers do on a click, a hover, a scroll, a key: go to a screen, open an overlay, play, change a look. Replaces what they did; [] takes it away. :hover and :active in your CSS need none of this. Answers what is set."),
        t("get_interactions", "id?", "", "Read what the layers of a screen or of the page do, in the words set_interactions takes."),
        t(SITE, "query?", "", "The person's real website when it is open in Build: its pages, sizes, colors, lists of contents, what waits. Call it when they speak of their site; you then work there. query finds pages by title."),
        t("open_site_page", "page? size?", "", "Go to another page of the site, by title, address or id, or see it at another size. Changes on the page you leave are kept."),
        t("bind_to_data", "id field?", "Change the data", "What an element of a site comes from, and which fields of the contents it can show. With field, it shows that one."),
        t("style_whole_site", "id? styles? colors?", "Change the whole site", "Change the look of all elements of one kind on the site, such as every button like id, or the site's own colors."),
        t("get_site_contents", "list? query? content?", "", "Read the contents of the site: articles, products, collections. Read only: they are written in the site's own tool."),
        t("get_site_changes", "", "", "What is prepared for the site, by number, and what the site does not take, with why. Nothing of it is sent yet."),
        t("drop_site_changes", "numbers", "Take back", "Take back prepared changes, by their numbers in get_site_changes. The others stay."),
        t("create_site_page", "name list?", "New page", "Ask the person for a new, empty page on the site: it is made once they accept, as a draft visitors do not see, and opens for you to fill."),
        t("review_site_changes", "", "", "Show the person what is prepared, when you are done. Only they can send it or put it online."),
        t(PROJECT, "ids?", "", "Turn the design into a real project of code, React on TanStack Start, and open it in Build: frames become pages, what repeats components, samples src/data. The person chooses the folder. ids: only those frames. It is the front, ready for a back."),
        t("open_file", "name?", "Open document", "Go to another document of the person, by name: one that is open, or that they opened before. Without name, lists them. You then work there."),
        t("new_document", "name?", "New document", "Make a new, empty document in a tab of its own, and work there. Only when the person wants one: a new screen is a frame, not a document."),
        t("save_file", "", "Save document", "Write the document on the disk, where it is. When the person asks, or before you read its file yourself."),
        t("arrange_layers", "ids how", "Arrange layers", "Do to layers what the menus do: align, distribute, tidy, order, group, ungroup, frame, mask, join shapes (unite, subtract, intersect, exclude), flatten, outline a stroke. Answers the ids of what is there after."),
        t("get_code", "id as", "", "A layer as code for a developer, as Kalka exports it: React with Tailwind, HTML with Tailwind, HTML, CSS or SVG. To change the design, get_html."),
        t("export_layers", "ids? format? scale?", "Export", "Write layers, or the frames of the page, as files on the person's computer, in a folder of exports: png, jpg, webp, svg, pdf, pptx, html, html-tailwind, tailwind-jsx, mp4, webm, gif or fig. When they ask for files."),
        t("find_fonts", "query?", "", "Find free, open source fonts by name, and which ones the document has."),
        t("add_font", "name", "Add a font", "Put a free font in the document, so that it shows on every computer. Before you write with a font that is not there."),
        t("add_screen_sizes", "ids", "Add screen sizes", "Make the tablet and phone versions of wide screens, laid out again for their width. They stay one screen in three sizes."),
        t("find_library_components", "query?", "", "The components of the libraries on this computer, which the document can take. Before you draw what the person's design system has."),
        t("add_library_component", "name library?", "Add library component", "Bring a component of a library in the document; use_component then places it."),
        t("import_website", "address", "Import page", "Turn a page of the web into layers, as a new frame of the page, with its pictures. When the person wants to start from a site."),
        t("set_status", "text", "", "Tell the person what you are doing, in a few words. Only along with another call."),
        t("plan_sections", "sections", "", "Announce the sections of a long page before writing them: their outlines show where they will be."),
        t("finish_working_on_nodes", "node_ids?", "", "Say that you are done with layers, or with everything. done: true says it too."),
    ];
    ALL
}
pub fn named(name: &str) -> Option<&'static Tool> {
    tools().iter().find(|t| t.name == name)
}

impl Tool {
    /// A word that means something else to this tool than to the others.
    fn input(&self, word: &str) -> Value {
        let text = |s: &str| json!({ "type": "string", "description": s });
        match (self.name, word) {
            ("edit_html", "replace") => text("What takes its place"),
            ("get_site", "query") => text("Words of a page's title"),
            ("get_site_contents", "query") => text("Words of a title"),
            _ => input(word),
        }
    }
    pub fn schema(&self) -> Value {
        let words = || self.takes.split_whitespace();
        let props: serde_json::Map<String, Value> = words().map(|w| w.trim_end_matches('?')).map(|w| (w.into(), self.input(w))).collect();
        let must: Vec<&str> = words().filter(|w| !w.ends_with('?')).collect();
        if must.is_empty() { json!({ "type": "object", "properties": props }) } else { json!({ "type": "object", "properties": props, "required": must }) }
    }
}

/// `tools/list`. `site`: for a site made elsewhere. `off` are those the person switched off; `whole` is for an agent that wants every tool.
pub fn list(off: &[String], whole: bool, to: Reader, site: bool) -> Value {
    let judges = to == Reader::Reviewer;
    // It has the few that show a design: each step it takes reads them all again.
    let looks = |t: &Tool| !judges || matches!(t.name, "get_screenshot" | "get_page_tree" | "get_node" | "get_html");
    let shown = |t: &&Tool| looks(t) && !off.iter().any(|o| o == t.name) && if whole { t.name != FIND && t.name != RUN } else { judges || if site { ON_A_SITE } else { LISTED }.contains(&t.name) };
    let one = |t: &Tool| {
        let reads = t.step.is_empty() && t.name != RUN;
        // Claude Code would otherwise spend a step on looking for them.
        json!({ "name": t.name, "description": t.about, "inputSchema": t.schema(), "annotations": { "readOnlyHint": reads, "destructiveHint": false, "openWorldHint": false }, "_meta": { "anthropic/alwaysLoad": true } })
    };
    let mut all: Vec<Value> = tools().iter().filter(shown).map(one).collect();
    if judges {
        all.push(json!({ "name": REVIEW, "description": "Give your review, once and whole: it is pinned on the canvas for the person.", "inputSchema": { "type": "object", "properties": {
            "notes": { "type": "array", "description": "3 to 8, the worst first", "items": { "type": "object", "properties": {
                "layer": { "type": "string", "description": "The id of the very layer it is about" },
                "severity": { "type": "string", "enum": ["blocking", "important", "minor"] },
                "problem": { "type": "string", "description": "What is wrong and whom it hurts, in one or two short sentences" },
                "fix": { "type": "string", "description": "One change, with its values" }
            }, "required": ["layer", "severity", "problem", "fix"] } },
            "score": { "type": "number", "description": "Out of 10" },
            "verdict": { "type": "string", "description": "Two or three sentences: what works and must stay, then what the problems have in common" }
        }, "required": ["notes", "score", "verdict"] }, "annotations": { "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false }, "_meta": { "anthropic/alwaysLoad": true } }))
    }
    if to == Reader::Chat {
        all.push(json!({ "name": ASK, "description": "Ask the person to choose, when the answer changes the design and you cannot know it. They see a card. Never to confirm what they asked for.", "inputSchema": { "type": "object", "properties": {
            "question": { "type": "string" },
            "options": { "type": "array", "description": "2 to 5, the one you advise first", "items": { "type": "object", "properties": { "label": { "type": "string" }, "about": { "type": "string" }, "photo": { "type": "string", "description": "Only for a choice of look or mood: 2 or 3 English words, to show a photo of it" }, "colors": { "type": "array", "description": "Only for a choice of look: its 3 colors in hex, drawn as a small page: ground, words, accent", "items": { "type": "string" } }, "font": { "type": "string", "description": "With colors: the font of its titles, one the document has" } }, "required": ["label"] } }
        }, "required": ["question"] }, "annotations": { "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false }, "_meta": { "anthropic/alwaysLoad": true } }));
        all.push(json!({ "name": SHARE, "description": "Have other agents draw at the same time as you. For several screens or variants: first draw one yourself, which sets the look, then share the others in one call. Not for one screen.", "inputSchema": { "type": "object", "properties": {
            "tasks": { "type": "array", "description": "One per agent. Each reads only this: say what to draw with its words, and the id of the frame whose look to follow", "items": { "type": "string" } }
        }, "required": ["tasks"] }, "annotations": { "readOnlyHint": false, "destructiveHint": false, "openWorldHint": false }, "_meta": { "anthropic/alwaysLoad": true } }));
        // One that works alone has neither.
        all.retain(|t| !off.iter().any(|o| t["name"] == **o))
    }
    Value::Array(all)
}

/// `find_tools`.
pub fn find(query: &str) -> String {
    static WORDS: LazyLock<Vec<(&Tool, Vec<String>, Vec<String>)>> = LazyLock::new(|| tools().iter().filter(|t| t.name != FIND && t.name != RUN).map(|t| (t, words(t.name), words(&format!("{} {}", t.about, t.takes)))).collect());
    let asked = words(query);
    let near = |a: &str, b: &str| a == b || a.len() > 3 && b.len() > 3 && (a.starts_with(b) || b.starts_with(a));
    let score = |name: &[String], about: &[String]| asked.iter().map(|q| if name.iter().any(|w| near(w, q)) { 3 } else { about.iter().any(|w| near(w, q)) as i32 }).sum::<i32>();
    let mut found: Vec<(i32, &Tool)> = WORDS.iter().map(|(t, n, a)| (score(n, a), *t)).filter(|f| f.0 > 0).collect();
    found.sort_by_key(|f| -f.0);
    if found.is_empty() {
        return format!("Nothing for {query:?}. The tools there are: {}.", WORDS.iter().map(|w| w.0.name).collect::<Vec<_>>().join(", "));
    }
    found.iter().take(5).map(|(_, t)| format!("{}: {}\ninput {}", t.name, t.about, t.schema())).collect::<Vec<_>>().join("\n\n")
}
fn words(s: &str) -> Vec<String> {
    s.split(|c: char| !c.is_alphanumeric()).filter(|w| w.len() > 1).map(|w| w.to_lowercase()).map(|w| if w.len() > 3 { w.trim_end_matches('s').to_string() } else { w }).collect()
}
