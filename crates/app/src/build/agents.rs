// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! AI agents at work on a site made elsewhere. They have the tools of a design; what is added here is what a site
//! needs: each answer says what the site takes and what it does not, and that is put back at once. They prepare;
//! the person alone makes a page, sends, and puts online.
use super::changes::{self, Made};
use super::{Doing, Msg, Open, Told, Tool, board, data, gather, go, paint, see_at, send, sizes, tools, view};
use super::make::{self, Stand as Goes};
use crate::bell::Tone;
use crate::words::say;
use crate::{Kalka, Tab, t};
use kalka_agent::{Answer, Outcome, PROJECT, SITE, SITES, Worker, id_of, run};
use kalka_doc::{Doc, Id};
use kalka_sites::model::{Cannot, Change, Edit, Field, Reach, Size, State as Under, Value, What};
use kalka_style::Rgba;
use kalka_ui::Cx;
use serde_json::{Value as Json, json};
use std::collections::HashMap;
use std::fmt::Write as _;
use std::sync::{Arc, Mutex, Weak};
use kalka_here::Instant;
use std::time::Duration;

/// How long an agent waits for a page to open, and for the person to say yes to a new one: programs give up a call
/// after a minute.
const OPENS: Duration = Duration::from_secs(50);
const SAYS: Duration = Duration::from_secs(45);
/// A page that came is laid out within this.
const DRAWN: Duration = Duration::from_millis(250);
/// While something is read from the site or sent there, its answers have to wait.
const BUSY: Duration = Duration::from_secs(20);
/// How much of a page is said when it opens, and how many lines of a list.
const SEEN: usize = 5000;
const ROWS: usize = 60;

pub type Reply = Box<dyn FnOnce(Answer) + Send>;
/// An agent: that of a conversation, or of another app.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Who {
    pub chat: Option<u64>,
    pub session: Option<u64>,
}

/// The new page an agent asks for.
pub struct Wish {
    pub title: String,
    list: String,
    /// What the agent is called.
    pub by: String,
    pub is: Stand,
}
#[derive(PartialEq, Clone, Debug)]
pub enum Stand {
    Asked,
    Making,
    Made(String),
    No,
    Not(String),
}
impl Wish {
    pub fn failed(&mut self, why: &str) {
        if self.is == Stand::Making {
            self.is = Stand::Not(why.into())
        }
    }
}

#[derive(Default)]
pub struct State {
    waits: Vec<Wait>,
    /// What the pages agents were told of are called, by site and by item.
    known: Known,
}
type Known = Arc<Mutex<HashMap<(String, String), String>>>;
struct Wait {
    of: Weak<()>,
    who: Who,
    what: Until,
    since: Instant,
    reply: Reply,
}
#[derive(Clone)]
enum Until {
    Page(Option<String>),
    /// The same, for one that was just made.
    Made(Option<String>),
    Wish,
    /// The folder of the project a design becomes, and its code in it.
    Project,
    /// The pictures of the field that was chosen: the revision before it, and what was there.
    Pictures(Before, u64),
}

// ---- which calls are for here

/// A call for this tab is done here, or at least held to what a site takes.
pub fn is_there(k: &Kalka, at: usize, tool: &str) -> bool {
    let of_all = matches!(tool, "get_project_memory" | "update_project_memory" | "set_status" | "find_tools" | "find_icons") || crate::agent::comments::TOOLS.contains(&tool);
    SITES.contains(&tool) || tool == PROJECT || k.tabs.get(at).is_some_and(|t| t.site.is_some()) && !of_all
}
/// It has to wait: another call of the same agent does, or the site is busy.
pub fn waits(k: &mut Kalka, at: usize, who: Who) -> bool {
    if k.on_sites.waits.iter().any(|w| w.who == who) {
        return true;
    }
    let Some(o) = k.tabs.get_mut(at).and_then(|t| t.site.as_deref_mut()) else { return false };
    let is_busy = o.going.is_some() || o.is_sending() || o.platform.as_ref().is_some_and(|p| p.try_lock().is_err());
    if !is_busy {
        o.held = None;
        return false;
    }
    o.held.get_or_insert_with(Instant::now).elapsed() < BUSY
}
/// Those that put a picture in the page are done where they are for a design too.
pub fn goes_on(k: &Kalka, at: usize, _: Who, tool: &str, _: &Json) -> bool {
    crate::draw::TOOLS.contains(&tool) && k.tabs.get(at).is_some_and(|t| t.site.is_some())
}

// ---- what a site has no place for

fn word<'a>(a: &'a Json, n: &str) -> &'a str {
    a[n].as_str().unwrap_or("").trim()
}
/// It names layers it knows from before.
fn names_layers(a: &Json) -> bool {
    ["id", "ids", "root_id", "parent_id", "replace_id", "within", "operations"].iter().any(|n| !a[*n].is_null())
}
/// Why this is not for a site, or not now.
pub fn refuses(k: &mut Kalka, at: usize, who: Who, tool: &str, a: &Json) -> Option<String> {
    let o = k.tabs.get(at)?.site.as_deref()?;
    if !o.is_ready() {
        return Some("No page of the site is open yet: the person is choosing it or opening it in Build. Try again once it is there.".into());
    }
    let changes = kalka_agent::changing().any(|c| c == tool);
    if o.is_sending() && (changes || tool == "open_site_page") {
        return Some("The person is sending what was prepared. Nothing was done: try again in a moment.".into());
    }
    let needs_page = !SITES.contains(&tool) || matches!(tool, "bind_to_data" | "style_whole_site");
    if o.leaf.was.is_none() && needs_page {
        return Some("No page of this site is on the canvas. get_site has its pages, open_site_page opens one.".into());
    }
    let page = page_name(o);
    if let Some(w) = k.agents.worker_of(who.chat, who.session)
        && std::mem::take(&mut w.stale)
        && names_layers(a)
    {
        return Some(format!("Another page of the site is on the canvas since your last call: {page:?}. The ids you have are of the page before. Nothing was done: look again with find_nodes."));
    }
    let d = &k.tabs.get(at)?.edit.doc;
    let is_board = |n: &str| {
        let one = |v: &Json| v.as_str().and_then(|s| kalka_agent::layer_named(d, s)).is_some_and(|i| d.is_artboard(i));
        a[n].as_array().map_or_else(|| one(&a[n]), |all| all.iter().any(one))
    };
    let why = match tool {
        "set_variable" | "delete_variables" | "import_tokens" => "A site keeps its own variables. For one of its colors: style_whole_site with colors. For one element: batch_update.",
        "update_css_class" => "The classes are the site's own, in its code. For every element of a kind: style_whole_site. For one: batch_update with styles.",
        "create_page" | "change_page" => "create_site_page asks the person for a new page.",
        "switch_page" => "open_site_page goes to another page of the site.",
        "list_pages" => "get_site has the pages of the site.",
        "write_component" | "use_component" | "get_components" | "find_library_components" | "add_library_component" => "A site has no components of Kalka. clone_node makes one more of an element that is there; write_html draws a new one.",
        "animate_layers" | "arrange_layers" | "add_font" | "add_screen_sizes" | "import_website" | "set_interactions" | "link_screens" | "set_launch_details" | "set_frame_review" => "This is for designs: a site made elsewhere does not take it.",
        "undo" if d.last_label() == Some(sizes::STEP) => "The page went to another size since your change. get_site_changes and drop_site_changes take back what you want.",
        "write_html" | "generate_image" | "generate_svg" | "find_photo" if a["parent_id"].is_null() && a["replace_id"].is_null() => "Say where in the page: parent_id, with insert_index for its place there, or replace_id. The page itself is the only frame.",
        "write_html" | "generate_image" | "generate_svg" | "find_photo" if is_board("parent_id") || is_board("replace_id") => "This is the window the page is seen in, not a part of it. Give the layer inside it that holds the sections, one with data-kalka-from beside them.",
        "delete_node" if is_board("ids") => "This is the page itself. Give the layers in it to take away.",
        "clone_node" | "reparent_node" if is_board("id") => "This is the page itself. Give a layer in it.",
        "write_html" | "edit_html" if ["html", "replace"].iter().any(|n| word(a, n).to_lowercase().contains("<style")) => "A site takes no <style>: write the same with inline styles.",
        _ => return None,
    };
    Some(why.into())
}

// ---- the calls

/// A tool of an agent, for the site of this tab or for the one it asks for.
pub fn call(k: &mut Kalka, at: usize, who: Who, tool: &str, a: &Json, reply: Reply) {
    if tool == PROJECT {
        return project(k, at, who, a, reply);
    }
    let (mut at, mut reply) = (at, reply);
    if k.tabs[at].site.is_none() {
        let best = |i: &usize| (*i == k.tab, k.tabs[*i].site.as_ref().is_some_and(|o| o.is_ready()), k.tabs[*i].shown);
        let Some(i) = (0..k.tabs.len()).filter(|i| k.tabs[*i].site.as_ref().is_some_and(|o| o.is_ready())).max_by_key(best) else {
            return reply(Answer::refused("No site is open. Ask the person to open theirs in Kalka: Build, at the top left, then WordPress, Webflow, Shopify or Codebase. To make the design that is open a project there: run_tool make_project."));
        };
        let Some(n) = who.session else {
            return reply(Answer::refused("This conversation is about a design. The site is in Build, at the top left, with a conversation of its own: tell the person to ask there. To make this design a project there: run_tool make_project."));
        };
        k.agents.send_to(n, &k.tabs[i]);
        at = i;
        let first = format!("You work on the site now, no longer in the design.\n\n{}\n\nCall the tools of a site that are not in your list with run_tool:\n{}\n", kalka_agent::ON_A_SITE, beside());
        let then = reply;
        reply = Box::new(move |mut a: Answer| {
            a.text = format!("{first}\n{}", a.text);
            then(a)
        })
    }
    if let Some(why) = refuses(k, at, who, tool, a) {
        return reply(Answer::refused(why));
    }
    match tool {
        SITE => site(k, at, a, reply),
        "get_site_contents" => contents(k, at, a, reply),
        "open_site_page" => open(k, at, who, a, reply),
        "get_site_changes" => {
            super::follow_in(k, at);
            let said = k.tabs[at].site.as_deref().map(|o| prepared(o, &k.tabs[at].edit.doc)).unwrap_or_default();
            reply(Answer::said(said))
        }
        "drop_site_changes" => drop_some(k, at, who, a, reply),
        "bind_to_data" => bind(k, at, who, a, reply),
        "style_whole_site" => whole(k, at, who, a, reply),
        "create_site_page" => new_page(k, at, who, a, reply),
        "review_site_changes" => review(k, at, who, reply),
        _ => {
            let done = work(k, at, who, !matches!(tool, "undo" | "redo"), |k, w| run(&mut k.tabs[at], w, tool, a));
            let reply = if tool == "get_html" { looks(k, at, a, reply) } else { reply };
            end(k, done, reply)
        }
    }
}
fn beside() -> String {
    let one = |n: &&&str| kalka_agent::named(n).map(|t| format!("- {} {}: {}", t.name, t.takes, t.about));
    SITES[1..].iter().filter_map(|n| one(&n)).collect::<Vec<_>>().join("\n")
}
/// What it is called, for the person.
fn name_of(k: &Kalka, who: Who) -> String {
    k.agents.name_of(who.chat, who.session).filter(|n| !n.trim().is_empty()).unwrap_or_else(|| t("Agent").into())
}
/// Does this as if that tab was in front.
fn in_tab<R>(k: &mut Kalka, at: usize, f: impl FnOnce(&mut Kalka) -> R) -> R {
    let was = std::mem::replace(&mut k.tab, at);
    let r = f(k);
    k.tab = was;
    r
}
/// Nobody else can stand for it: the agent is there, or its conversation is over.
fn with<R>(k: &mut Kalka, who: Who, f: impl FnOnce(&mut Kalka, &mut Worker) -> R) -> Option<R> {
    let mut w = std::mem::take(k.agents.worker_of(who.chat, who.session)?);
    let r = f(k, &mut w);
    if let Some(at) = k.agents.worker_of(who.chat, who.session) {
        *at = w
    }
    Some(r)
}

// ---- a change, and what the site makes of it

/// What was changed before a call: each edit, and whether the site takes it.
type Before = Vec<(Edit, bool)>;
fn stands(o: &Open) -> Before {
    o.leaf.made.iter().zip(&o.leaf.plans).map(|(m, p)| (m.edit.clone(), p.is_ok())).collect()
}
struct Done {
    out: Outcome,
    note: String,
    /// The site takes none of it.
    failed: bool,
}
fn end(k: &mut Kalka, d: Option<Done>, reply: Reply) {
    let Some(Done { out, note, failed }) = d else { return reply(Answer::refused("This conversation is over.")) };
    let then = move |mut a: Answer| {
        if failed {
            return reply(Answer::refused(note));
        }
        if !note.is_empty() {
            a.text = format!("{}\n{note}", a.text).trim().into()
        }
        reply(a)
    };
    match out {
        Outcome::Done(a) => then(a),
        Outcome::Look(s) if !failed => k.agents.studio().take(s, then),
        Outcome::Look(_) => then(Answer::default()),
    }
}
/// Does something to the page for an agent, then puts back what the site does not take. `mends`: not for what only
/// goes back to where one was.
fn work(k: &mut Kalka, at: usize, who: Who, mends: bool, f: impl FnOnce(&mut Kalka, &mut Worker) -> Outcome) -> Option<Done> {
    super::follow_in(k, at);
    let before = stands(k.tabs[at].site.as_deref()?);
    let by = name_of(k, who);
    with(k, who, |k, w| {
        let (rev, steps) = (k.tabs[at].edit.doc.rev(), k.tabs[at].edit.doc.steps());
        let out = f(k, w);
        if k.tabs[at].edit.doc.rev() == rev {
            return Done { out, note: String::new(), failed: false };
        }
        k.tabs[at].worked(&by, rev);
        let (note, failed) = weigh(k, at, w, &before, steps, mends);
        Done { out, note, failed }
    })
}
/// What the site makes of what was just done, in words; what it does not take is put back.
fn weigh(k: &mut Kalka, at: usize, w: &mut Worker, before: &Before, steps: usize, mends: bool) -> (String, bool) {
    again(k, at, w);
    alike(k, at, w, before);
    let Tab { edit, site: Some(o), .. } = &mut k.tabs[at] else { return Default::default() };
    if o.late {
        return ("The site is busy: get_site_changes says in a moment what it takes of this.".into(), false);
    }
    let was = |e: &Edit| before.iter().any(|b| b.0 == *e);
    let bad: Vec<(Made, Cannot)> = o.leaf.made.iter().zip(&o.leaf.plans).filter(|(m, _)| !was(&m.edit)).filter_map(|(m, p)| Some((m.clone(), *p.as_ref().err()?))).collect();
    let mut out = String::new();
    if mends && !bad.is_empty() {
        // Some of a look may be taken without the rest.
        let less: Vec<(Made, Cannot, bool)> = bad.into_iter().map(|(m, why)| part_of(o, &m).map_or((m, why, true), |p| (p, why, false))).collect();
        // What was prepared before on the same element would go with it.
        let over = less.iter().any(|(m, _, whole)| *whole && before.iter().any(|b| b.1 && b.0.on == m.edit.on && std::mem::discriminant(&b.0.what) == std::mem::discriminant(&m.edit.what)));
        let good = o.leaf.made.iter().zip(&o.leaf.plans).any(|(m, p)| p.is_ok() && !was(&m.edit)) || less.iter().any(|l| !l.2);
        let none = over || !good;
        let lines: Vec<String> = less.iter().map(|(m, why, _)| format!("- {}: {}", said(o, &edit.doc, m), refusal(o, m, *why))).collect();
        edit.doc.without_last(|d| {
            w.mend(d, steps, |d| {
                less.iter().for_each(|l| changes::undo(d, &l.0));
                !none
            })
        });
        again(k, at, w);
        if none {
            return (format!("Nothing was changed: the site does not take this.\n{}", lines.join("\n")), true);
        }
        let _ = write!(out, "The site does not take this, so it is as it was there:\n{}\n", lines.join("\n"));
    }
    let Some(o) = k.tabs[at].site.as_deref() else { return (out, false) };
    let new: Vec<(&Made, &kalka_sites::model::Write)> = o.leaf.made.iter().zip(&o.leaf.plans).filter(|(m, _)| !was(&m.edit)).filter_map(|(m, p)| Some((m, p.as_ref().ok()?))).collect();
    if new.is_empty() && mends && o.leaf.made.len() >= before.len() {
        let _ = writeln!(out, "Nothing of this changes the site: names and the frame around the page are only of the canvas.");
    }
    let own = |m: &Made| !matches!(m.edit.what, What::Color { .. } | What::Style { reach: Reach::Everywhere, .. });
    match new.iter().filter(|(m, _)| own(m)).map(|(_, w)| w.touches).min_by_key(|t| t.map_or(0, |n| usize::MAX - n)) {
        Some(None) => out.push_str("It is in a part that every page of the site has: it changes on all of them once sent. The others are still drawn here as they are online.\n"),
        Some(Some(n)) if n > 1 => drop(writeln!(out, "It is in a part that {n} pages have: it changes on all of them.")),
        _ => {}
    }
    if o.size != Size::All && new.iter().any(|(m, _)| matches!(m.edit.what, What::Style { size, .. } if size != Size::All)) {
        let _ = writeln!(out, "These styles hold on a {} only.", if o.size == Size::Phone { "phone" } else { "tablet" });
    }
    let has_link = |s: &str| s.contains("<a ");
    if let Some(was) = &o.leaf.was
        && new.iter().any(|(m, _)| matches!(&m.edit.what, What::Words(w) if !has_link(w)) && m.layers.first().is_some_and(|i| was.has(*i) && has_link(&was.inner_html(*i))))
    {
        out.push_str("The links that were in these words are gone. To keep them, change the HTML around them with edit_html.\n")
    }
    let _ = write!(out, "Prepared for the site: {}. Not sent.", count(o.good().len()));
    (out, false)
}
fn count(n: usize) -> String {
    if n == 1 { "1 change".into() } else { format!("{n} changes") }
}
/// Reads the changes of the page again; what that added to the last step is of the agent too.
fn again(k: &mut Kalka, at: usize, w: &mut Worker) {
    let rev = k.tabs[at].edit.doc.rev();
    k.tabs[at].edit.tidy();
    super::follow_in(k, at);
    w.pass_over(rev, k.tabs[at].edit.doc.rev())
}
/// What is of a kind that changes everywhere at once: the others of the page follow.
fn alike(k: &mut Kalka, at: usize, w: &mut Worker, before: &Before) {
    let Tab { edit, site: Some(o), .. } = &mut k.tabs[at] else { return };
    let is_new = |m: &&Made| matches!(m.edit.what, What::Style { reach: Reach::Everywhere, .. }) && !before.iter().any(|b| b.0 == m.edit);
    let of: Vec<Id> = o.leaf.made.iter().filter(is_new).filter_map(|m| changes::owner(&edit.doc, *m.layers.first()?)).collect();
    let Some(was) = &o.leaf.was else { return };
    let rev = edit.doc.rev();
    for of in of {
        let Some(p) = changes::piece(&o.leaf.page, &changes::look_of(&edit.doc, of)) else { continue };
        let all = changes::shared(&edit.doc, &o.leaf.page, edit.body()).remove(&p.shared).unwrap_or_default();
        // One is enough: those that follow it changed with it.
        if changes::mirror(was, &mut edit.doc, of, &all) {
            break;
        }
    }
    if edit.doc.rev() != rev {
        w.pass_over(rev, edit.doc.rev());
        again(k, at, w)
    }
}
/// Of a look the site does not take whole, the part it does not take.
fn part_of(o: &Open, m: &Made) -> Option<Made> {
    let What::Style { style, size, state, reach } = &m.edit.what else { return None };
    if style.len() < 2 || m.cannot.is_some() {
        return None;
    }
    let p = o.platform.as_ref()?.try_lock().ok()?;
    let alone: Vec<Edit> = style.iter().map(|s| Edit { on: m.edit.on.clone(), what: What::Style { style: vec![s.clone()], size: *size, state: *state, reach: *reach } }).collect();
    let bad: Vec<String> = style.iter().zip(p.plan(&o.leaf.page, &alone)).filter(|(_, p)| p.is_err()).map(|(s, _)| s.0.clone()).collect();
    (!bad.is_empty() && bad.len() < style.len()).then(|| m.only(&bad))
}

// ---- in the words of agents

fn short(s: &str, most: usize) -> String {
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if s.chars().count() <= most { s } else { s.chars().take(most).collect::<String>() + "…" }
}
fn noun(d: &Doc, id: Id) -> String {
    let kind = match view::noun(d, id) {
        view::Noun::Button => "button",
        view::Noun::Title => "title",
        view::Noun::Text => "text",
        view::Noun::Image => "image",
        view::Noun::Block => "block",
    };
    let words = short(&d.text_of(id), 40);
    if words.is_empty() { format!("{kind} {}", id_of(d, id)) } else { format!("{kind} {} {words:?}", id_of(d, id)) }
}
/// A change in a line: the element, and what it has now.
fn said(o: &Open, d: &Doc, m: &Made) -> String {
    let id = m.layers.first().copied();
    let is_gone = matches!(m.edit.what, What::Remove);
    let name = match (id, &o.leaf.was) {
        (Some(i), Some(was)) if is_gone && was.has(i) => noun(was, i),
        (Some(i), _) if d.has(i) => noun(d, i),
        _ => "element".into(),
    };
    let what = match &m.edit.what {
        What::Words(w) => format!("words {:?}", short(&changes::short(w), 80)),
        What::Link(to) => format!("leads to {to:?}"),
        What::Picture { .. } => "another picture".into(),
        What::Style { style, size, state, reach } => {
            let all: Vec<String> = style.iter().take(8).map(|(n, v)| if v.is_empty() { format!("{n} taken away") } else { format!("{n}: {}", short(v, 40)) }).collect();
            let size = match size {
                Size::All => "",
                Size::Tablet => ", on a tablet",
                Size::Phone => ", on a phone",
            };
            let state = match state {
                Under::Always => "",
                Under::Hover => ", under the pointer",
                Under::Focus => ", with the keyboard on it",
                Under::Pressed => ", while pressed",
            };
            format!("{}{}{size}{state}{}", all.join("; "), if style.len() > 8 { "; …" } else { "" }, if *reach == Reach::Everywhere { ", everywhere on the site" } else { "" })
        }
        What::Value(_) => "another value".into(),
        What::Show(Some(f)) => format!("shows the field {f}"),
        What::Show(None) => "words of its own".into(),
        What::Add { .. } => {
            let has = |s| d.has(id.unwrap_or_default()) && d.walk(id.unwrap_or_default()).any(|i| !sizes::own(d, i, s).is_empty());
            match (has(Size::Tablet), has(Size::Phone)) {
                (true, true) => "new, with styles of its own on a tablet and on a phone".into(),
                (true, false) => "new, with styles of its own on a tablet".into(),
                (false, true) => "new, with styles of its own on a phone".into(),
                _ => "new".into(),
            }
        }
        What::Copy => "one more".into(),
        What::Another { edits, .. } if edits.is_empty() => "one more".into(),
        What::Another { edits, .. } => format!("one more, with {} changes of its own", edits.len()),
        What::Place { .. } => "a component of the site".into(),
        What::Move { .. } => "moved".into(),
        What::Remove => "taken away".into(),
        What::Repeat { count, .. } => format!("a list of {count}"),
        What::Color { id, value } => return format!("color of the site {:?}: {value}", o.site.colors.iter().find(|c| c.id == *id).map_or(id, |c| &c.name)),
    };
    format!("{name}, {what}")
}
fn refusal(o: &Open, m: &Made, why: Cannot) -> String {
    let about = match why {
        Cannot::Unknown if matches!(m.edit.what, What::Words(_)) => "only a part of what the site keeps there as one text, or words its code makes. Try the element that holds all of them",
        Cannot::Unknown if matches!(m.edit.what, What::Copy | What::Another { .. } | What::Add { .. }) => "nothing there says where a new element would go. Put it beside an element that has data-kalka-from",
        Cannot::Unknown => "nothing says where this is on the site. Try the element around it, or one inside it, that has data-kalka-from",
        Cannot::Rights => "the account of the person may not change this",
        Cannot::Locked => "locked on the site",
        Cannot::Shared => "its look is that of all the ones it was copied from. Give the copy other words, links and pictures only, or change them all on one that was there",
        Cannot::Kind => "the site has no setting for this here",
        Cannot::Variants => "this is set on each variant of the product, in the shop",
        Cannot::Given => "the site works this out by itself",
        Cannot::Written => "it is the text or the picture of a content, written in the site's own tool. Its look can change here; bind_to_data shows another field",
        Cannot::Value => "this value does not fit here",
        Cannot::Old => "the site changed since it was read",
        Cannot::Dated => "made with an older version of the site's tool, which has to convert it first",
    };
    let looks = m.edit.on.item().and_then(|i| o.leaf.page.parts.get(i)).map(|p| &p.looks).filter(|l| !l.is_empty() && why == Cannot::Kind && matches!(m.edit.what, What::Style { .. }));
    match looks {
        Some(l) => format!("{about}. It takes {}", l.iter().take(40).cloned().collect::<Vec<_>>().join(", ")),
        None => about.into(),
    }
}
fn page_name(o: &Open) -> String {
    let all = view::lines(o);
    all.iter().find(|l| l.item == o.item).map(|l| l.name.to_string()).or_else(|| o.titles.get(o.item.as_ref()?).cloned()).unwrap_or_else(|| "Home page".into())
}
fn at_size(s: Size) -> &'static str {
    match s {
        Size::All => "desktop",
        Size::Tablet => "tablet",
        Size::Phone => "phone",
    }
}
/// The site of a tab and how it stands, with as many of its pages as this.
pub fn told(t: &Tab, most: usize) -> Option<String> {
    let o = t.site.as_deref()?;
    if !o.is_ready() {
        return Some("The person is choosing a site or opening it: there is no page yet.".into());
    }
    let mut out = format!("The site: {:?}, {}", o.name(), Tool::of(&o.site.tool).map_or(o.site.tool.as_str(), |t| t.name()));
    if !o.site.address.is_empty() {
        let _ = write!(out, ", {}", o.site.address);
    }
    if o.leaf.was.is_some() {
        let _ = write!(out, "\nOpen now: {:?}, at {} size.", page_name(o), at_size(o.size));
        if let Some(b) = board(&t.edit.doc) {
            let _ = write!(out, " Its frame is {}.", id_of(&t.edit.doc, b));
        }
    }
    let lines = view::lines(o);
    if !lines.is_empty() {
        out.push_str("\nPages: ");
        let one = |l: &view::Line| {
            let to = o.briefs.iter().find(|b| Some(&b.id) == l.item.as_ref()).filter(|b| !b.address.contains("://") || tools::bare(&b.address).starts_with(tools::bare(&o.site.address))).map(|b| path(&b.address, &o.site.address)).filter(|p| !p.is_empty());
            format!("{:?} [{}]{}{}", l.name, l.item.as_deref().unwrap_or("home"), to.map(|p| format!(" /{p}")).unwrap_or_default(), if l.draft { " draft" } else { "" })
        };
        out.push_str(&lines.iter().take(most).map(one).collect::<Vec<_>>().join(", "));
        if lines.len() > most {
            let _ = write!(out, " and {} more: get_site with query finds one", lines.len() - most);
        }
    }
    let colors: Vec<String> = o.site.colors.iter().take(16).map(|c| format!("{} {}", c.name, now_of(o, &t.edit.doc, c))).collect();
    if !colors.is_empty() {
        let _ = write!(out, "\nColors: {}", colors.join(", "));
    }
    let fonts: Vec<&str> = o.site.fonts.iter().take(8).map(|f| f.name.as_str()).collect();
    if !fonts.is_empty() {
        let _ = write!(out, "\nFonts: {}", fonts.join(", "));
    }
    let lists: Vec<String> = super::kinds_of(&o.site).take(12).map(|l| format!("{:?} [{}]", l.name, l.id)).collect();
    if !lists.is_empty() {
        let _ = write!(out, "\nContents, read only: {}", lists.join(", "));
    }
    let _ = write!(out, "\nPrepared, not sent: {}", count(o.count()));
    if let Some(p) = &o.problem {
        let _ = write!(out, "\nWhat went wrong last, as the person reads it: {}", short(p, 300));
    }
    if !o.waiting.is_empty() {
        let _ = write!(out, "\nSent earlier, not online yet: {}", o.waiting.iter().take(8).map(|c| format!("{:?}", c.title)).collect::<Vec<_>>().join(", "));
    }
    Some(out)
}
/// A color of the site as the page has it, changed or not.
fn now_of(o: &Open, d: &Doc, c: &kalka_sites::model::Token) -> String {
    let mine = super::variable(&c.used).and_then(|n| Some(d.style(board(d)?, n).to_string())).filter(|v| !v.is_empty() && o.leaf.was.is_some());
    mine.unwrap_or_else(|| c.value.clone())
}
/// The changes of a page, each once: the lines of a list are one piece of the site.
fn each(all: &[Made]) -> Vec<&Made> {
    changes::all_edits(all.iter())
}
fn prepared(o: &Open, d: &Doc) -> String {
    let l = &o.leaf;
    let mut out = String::new();
    if o.late {
        out.push_str("The site is busy: ask again in a moment for what it takes.\n")
    }
    if !l.made.is_empty() {
        let _ = writeln!(out, "On {:?}, open now:", page_name(o));
        let plan = |m: &Made| l.made.iter().zip(&l.plans).find(|x| std::ptr::eq(x.0, m)).map(|x| x.1);
        for (i, (m, p)) in each(&l.made).into_iter().filter_map(|m| Some((m, plan(m)?))).enumerate().take(ROWS) {
            let end = match p {
                Err(why) if !o.late => format!(" NOT TAKEN: {}", refusal(o, m, *why)),
                Ok(w) if w.touches.is_none() && !matches!(m.edit.what, What::Color { .. }) => " (on every page)".into(),
                Ok(w) if w.touches.is_some_and(|n| n > 1) => format!(" (on {} pages)", w.touches.unwrap_or_default()),
                _ => String::new(),
            };
            let _ = writeln!(out, "{}. {}{end}", i + 1, said(o, d, m));
        }
    }
    let lines = view::lines(o);
    for (item, s) in o.stash.iter().filter(|s| !s.1.of.made.is_empty()) {
        let name = lines.iter().find(|l| l.item == *item).map_or("another page", |l| l.name);
        let _ = writeln!(out, "On {name:?}: {}. open_site_page goes there.", count(each(&s.of.made).len()));
    }
    if out.is_empty() {
        out.push_str("Nothing is prepared: the page is as it is on the site.\n")
    } else {
        out.push_str("Nothing of this is sent: the person does it.\n")
    }
    if !o.waiting.is_empty() {
        let _ = writeln!(out, "Sent earlier by the person, not online yet: {}.", o.waiting.iter().take(20).map(|c: &Change| format!("{:?}", c.title)).collect::<Vec<_>>().join(", "));
    }
    out.trim_end().into()
}

// ---- reading the site

/// Asks the site on a thread of its own.
fn ask(k: &Kalka, at: usize, reply: Reply, f: impl FnOnce(&super::Shared, &Known, &str) -> Result<String, super::Fail> + Send + 'static) {
    let Some(o) = k.tabs[at].site.as_deref() else { return };
    let Some(p) = o.platform.clone() else { return reply(Answer::refused("The site is not open yet.")) };
    let (known, site) = (k.on_sites.known.clone(), o.way.id.clone());
    kalka_here::thread::spawn(move || reply(f(&p, &known, &site).map_or_else(|e| Answer::refused(format!("The site did not answer: {}", tools::said(e))), Answer::said)));
}
fn note(known: &Known, site: &str, all: &[kalka_sites::model::Brief]) {
    let mut k = known.lock().unwrap_or_else(|e| e.into_inner());
    k.extend(all.iter().map(|b| ((site.to_string(), b.id.clone()), b.title.clone())))
}
fn rows(all: &[kalka_sites::model::Brief], more: bool) -> String {
    let one = |b: &kalka_sites::model::Brief| {
        let price = b.price.as_ref().map(|p| format!(", {}", p.shown(""))).unwrap_or_default();
        format!("- {:?} [{}]{}{price}{}", b.title, b.id, if b.address.is_empty() { String::new() } else { format!(" {}", b.address) }, if b.draft { ", draft" } else { "" })
    };
    let mut out = all.iter().take(ROWS).map(one).collect::<Vec<_>>().join("\n");
    if more || all.len() > ROWS {
        out.push_str("\n… and more: query finds one by its title")
    }
    out
}
fn site(k: &mut Kalka, at: usize, a: &Json, reply: Reply) {
    let q = word(a, "query").to_string();
    let Some(o) = k.tabs[at].site.as_deref() else { return };
    if q.is_empty() {
        return reply(Answer::said(told(&k.tabs[at], ROWS).unwrap_or_default()));
    }
    let list = super::first_list(&o.site).unwrap_or_default();
    ask(k, at, reply, move |p, known, site| {
        let (all, more) = if list.is_empty() { (vec![], false) } else { gather(p, &list, &q)? };
        note(known, site, &all);
        Ok(if all.is_empty() { format!("No page has {q:?} in its title.") } else { rows(&all, more) })
    })
}
fn contents(k: &mut Kalka, at: usize, a: &Json, reply: Reply) {
    let (list, q, one) = (word(a, "list"), word(a, "query").to_string(), word(a, "content").to_string());
    let Some(o) = k.tabs[at].site.as_deref() else { return };
    if !one.is_empty() {
        return ask(k, at, reply, move |p, known, site| {
            let i = tools::lock(p).item(&one)?;
            known.lock().unwrap_or_else(|e| e.into_inner()).insert((site.into(), i.id.clone()), i.title.clone());
            let mut out = format!("{:?} [{}]", i.title, i.id);
            if !i.address.is_empty() {
                let _ = write!(out, " {} (open_site_page shows its page)", i.address);
            }
            for f in &i.fields {
                let _ = write!(out, "\n- {}", field(f, 300));
            }
            if !i.variants.is_empty() {
                let _ = write!(out, "\n{} variants", i.variants.len());
            }
            out.push_str("\nRead only: the person changes it in the site's own tool.");
            Ok(out)
        });
    }
    let all: Vec<&kalka_sites::model::List> = super::kinds_of(&o.site).collect();
    let menu = || all.iter().map(|l| format!("{:?} [{}], {}", l.name, l.id, l.count)).collect::<Vec<_>>().join("\n");
    if all.is_empty() {
        return reply(Answer::said("This site has no contents besides its pages."));
    }
    let picked = match all.iter().find(|l| l.id == list || l.name.eq_ignore_ascii_case(list)) {
        Some(l) => l.id.clone(),
        None if list.is_empty() && all.len() == 1 => all[0].id.clone(),
        None if list.is_empty() => return reply(Answer::said(format!("The lists of contents. Give one as list:\n{}", menu()))),
        None => return reply(Answer::refused(format!("There is no list {list:?}. There are:\n{}", menu()))),
    };
    ask(k, at, reply, move |p, known, site| {
        let (all, more) = gather(p, &picked, &q)?;
        note(known, site, &all);
        Ok(if all.is_empty() { "Nothing there.".into() } else { format!("{}\nGive content, an id, for all its fields.", rows(&all, more)) })
    })
}
fn field(f: &Field, most: usize) -> String {
    let v = match &f.value {
        Value::Picture(None) => "no picture".into(),
        Value::Picture(Some(p)) => format!("picture {}", p.address),
        v => format!("{:?}", short(&super::contents::short(v), most)),
    };
    format!("{} [{}]: {v}", f.name, f.id)
}

// ---- going to a page

/// The part of an address after the site's own.
fn path(address: &str, home: &str) -> String {
    let a = tools::bare(address);
    a.strip_prefix(tools::bare(home)).unwrap_or(a).trim_matches('/').to_lowercase()
}
fn find_page(o: &Open, known: &Known, wanted: &str) -> Result<Option<String>, String> {
    let is = |a: &str| a.trim().eq_ignore_ascii_case(wanted);
    let home = o.site.address.as_str();
    if matches!(wanted.to_lowercase().as_str(), "home" | "/" | "home page") || !home.is_empty() && tools::bare(wanted) == tools::bare(home) {
        return Ok(None);
    }
    let lines = view::lines(o);
    if let Some(l) = lines.iter().find(|l| l.item.as_deref() == Some(wanted)) {
        return Ok(l.item.clone());
    }
    let named: Vec<&view::Line> = lines.iter().filter(|l| is(l.name)).collect();
    match named[..] {
        [one] => return Ok(one.item.clone()),
        [] => {}
        _ => return Err(format!("{} pages have this title. Give an id: {}.", named.len(), named.iter().map(|l| l.item.as_deref().unwrap_or("home")).collect::<Vec<_>>().join(", "))),
    }
    let to = path(wanted, home);
    if let Some(b) = o.briefs.iter().find(|b| !b.address.is_empty() && path(&b.address, home) == to) {
        return Ok(lines.iter().find(|l| l.item.as_ref() == Some(&b.id)).and_then(|l| l.item.clone()));
    }
    let known = known.lock().unwrap_or_else(|e| e.into_inner());
    let mine: Vec<&String> = known.iter().filter(|((s, i), title)| *s == o.way.id && (i == wanted || is(title))).map(|((_, i), _)| i).collect();
    match mine[..] {
        [one] => Ok(Some(one.clone())),
        _ => Err(format!("There is no page {wanted:?}. get_site has the pages; with query it looks for one by title.")),
    }
}
fn open(k: &mut Kalka, at: usize, who: Who, a: &Json, reply: Reply) {
    let size = match word(a, "size") {
        "" => None,
        "desktop" | "computer" => Some(Size::All),
        "tablet" => Some(Size::Tablet),
        "phone" | "mobile" => Some(Size::Phone),
        s => return reply(Answer::refused(format!("There is no size {s:?}: desktop, tablet or phone."))),
    };
    let known = k.on_sites.known.clone();
    let Some(o) = k.tabs[at].site.as_deref_mut() else { return };
    let to = match word(a, "page") {
        "" => o.item.clone(),
        p => match find_page(o, &known, p) {
            Ok(i) => i,
            Err(why) => return reply(Answer::refused(why)),
        },
    };
    if let Some(i) = &to
        && !o.titles.contains_key(i)
        && let Some(title) = known.lock().unwrap_or_else(|e| e.into_inner()).get(&(o.way.id.clone(), i.clone()))
    {
        o.titles.insert(i.clone(), title.clone());
    }
    let is_there = o.item == to && o.leaf.was.is_some();
    if is_there && size.is_none_or(|s| s == o.size) && word(a, "page").is_empty() && word(a, "size").is_empty() {
        return reply(Answer::refused("Give a page, a size, or both."));
    }
    in_tab(k, at, |k| {
        super::contents::update(k, super::contents::Msg::Leave);
        if let Some(s) = size {
            if is_there { see_at(k, s) } else if let Some(o) = k.site_mut() { o.size = s }
        }
        // The first page may have failed to come.
        match k.site().is_some_and(|o| o.item == to && o.going.is_none()) {
            _ if is_there => {}
            true => super::read(k, to.clone()),
            false => go(k, to.clone()),
        }
    });
    super::follow_in(k, at);
    wait(k, at, who, Until::Page(to), reply)
}
fn wait(k: &mut Kalka, at: usize, who: Who, what: Until, reply: Reply) {
    let Some(o) = k.tabs[at].site.as_deref() else { return };
    let w = Wait { of: Arc::downgrade(&o.me), who, what, since: Instant::now(), reply };
    if let Some(w) = look(k, w) {
        k.on_sites.waits.push(w)
    }
}
/// The page that is open, for who just came to it.
fn page_seen(k: &mut Kalka, at: usize, who: Who) -> Answer {
    if let Some(w) = k.agents.worker_of(who.chat, who.session) {
        w.stale = false
    }
    let tree = with(k, who, |k, w| run(&mut k.tabs[at], w, "get_page_tree", &json!({ "depth": 6 })));
    let Some(o) = k.tabs[at].site.as_deref() else { return Answer::default() };
    let mut out = format!("{:?} is open, at {} size.", page_name(o), at_size(o.size));
    let n = each(&o.leaf.made).len();
    if n > 0 {
        let _ = write!(out, " {} prepared on it.", count(n));
    }
    let is_shared = |p: &kalka_sites::model::Planned| p.as_ref().is_ok_and(|w| w.touches.is_none());
    if o.stash.values().any(|s| s.of.plans.iter().any(is_shared)) {
        out.push_str(" What you changed for every page from another one is not drawn here: it shows once sent.")
    }
    if let Some(Outcome::Done(a)) = tree {
        out.push('\n');
        if a.text.len() > SEEN {
            let end = a.text.char_indices().map(|c| c.0).take_while(|i| *i <= SEEN).last().unwrap_or(0);
            let end = a.text[..end].rfind('\n').unwrap_or(end);
            out.push_str(&a.text[..end]);
            out.push_str("\n… find_nodes and get_page_tree with root_id say the rest.")
        } else {
            out.push_str(a.text.trim_end())
        }
    }
    Answer::said(out)
}

/// Before a frame: what agents wait for may have come.
pub fn follow(k: &mut Kalka, cx: &mut Cx) {
    if k.on_sites.waits.is_empty() {
        return;
    }
    for w in std::mem::take(&mut k.on_sites.waits) {
        if let Some(w) = look(k, w) {
            k.on_sites.waits.push(w)
        }
    }
    if !k.on_sites.waits.is_empty() {
        cx.again_in(0.05)
    }
}
/// Gives back what still has to wait.
fn look(k: &mut Kalka, w: Wait) -> Option<Wait> {
    let Some(at) = k.tabs.iter().position(|t| t.site.as_ref().is_some_and(|o| Arc::as_ptr(&o.me) == w.of.as_ptr())) else {
        (w.reply)(Answer::refused("The person closed the site."));
        return None;
    };
    let late = w.since.elapsed();
    match w.what.clone() {
        Until::Page(to) | Until::Made(to) => {
            let o = k.tabs[at].site.as_deref()?;
            if o.item == to && o.leaf.was.is_some() && o.going.is_none() {
                // Its layers have their sizes once it is drawn; in a tab that is behind, it is not.
                let is_drawn = k.tab != at || k.is_home() || k.tabs[at].canvas.as_ref().is_some_and(|c| !c.is_busy()) && late > DRAWN;
                if !is_drawn && late < DRAWN * 8 {
                    return Some(w);
                }
                super::follow_in(k, at);
                let mut seen = page_seen(k, at, w.who);
                if matches!(w.what, Until::Made(_)) {
                    let d = &k.tabs[at].edit.doc;
                    let mine = |i: &Id| changes::look_of(d, *i).item() == to.as_deref() && d.layers(*i).next().is_none();
                    let place = d.walk(k.tabs[at].edit.body()).filter(|i| d.is_layer(*i)).find(mine).map(|i| format!(" Write in {}: it is empty, for that.", id_of(d, i)));
                    seen.text = format!("The person said yes, and the page is made: a draft visitors do not see.{}\n{}", place.unwrap_or_default(), seen.text)
                }
                (w.reply)(seen);
                return None;
            }
            if o.going.as_ref() != Some(&to) || late > OPENS {
                let why = o.problem.clone().unwrap_or_else(|| if late > OPENS { "it takes long. Look with get_site in a moment".into() } else { "the person went elsewhere".into() });
                (w.reply)(Answer::refused(format!("The page did not open: {why}. {:?} is still there.", page_name(o))));
                return None;
            }
            Some(w)
        }
        Until::Pictures(before, rev) => {
            // It is a step of the agent, whoever put it there first.
            data::came(&mut k.tabs[at]);
            if k.tabs[at].site.as_ref().is_some_and(|o| o.pictures.is_some()) && late < OPENS {
                return Some(w);
            }
            let now = k.tabs[at].edit.doc.rev();
            if now == rev {
                (w.reply)(Answer::refused("The picture did not come: nothing was changed."));
                return None;
            }
            let steps = k.tabs[at].edit.doc.steps().saturating_sub(1);
            let done = with(k, w.who, |k, x| {
                x.own(rev, now);
                weigh(k, at, x, &before, steps, false)
            }).map(|(note, _)| note).unwrap_or_default();
            (w.reply)(Answer::said(done));
            None
        }
        Until::Project => {
            let o = k.tabs[at].site.as_deref_mut()?;
            let is = o.make.as_ref().map(|m| m.is.clone());
            let answer = match is {
                None => Answer::refused("The person closed the question: no project was made. Do not ask again unless they want it."),
                Some(Goes::Asked) if late > SAYS => {
                    (w.reply)(Answer::said(format!("The person has not chosen a folder yet: Kalka still asks them, in Build. No project is made so far. Tell them, or call {PROJECT} again to wait.")));
                    return None;
                }
                Some(Goes::Asked | Goes::Making) if late <= OPENS => return Some(w),
                Some(Goes::Asked | Goes::Making) => {
                    (w.reply)(Answer::said(format!("Kalka is writing the project. Call {PROJECT} again to know where it is.")));
                    return None;
                }
                Some(Goes::Not(why)) => Answer::refused(format!("The project was not made: {why} The person can choose another folder on the card.")),
                Some(Goes::Made(folder)) => {
                    let pages: Vec<String> = o.make.iter().flat_map(|m| &m.pages).filter_map(|p| Some(format!("{:?} at /{}", p.name, p.route.as_ref()?))).collect();
                    let next = if w.who.chat.is_some() { "In Build it has a conversation of its own: the person goes on there." } else { "Once it is open, get_site leads you to it." };
                    Answer::said(format!("The project is written in {:?}: React on TanStack Start. Its libraries come now, which can take a minute, then it opens in Build by itself. {next}\nPages: {}.\nIt is the front alone. src/routes has the pages, src/components what repeats, src/data the samples the lists show: a back puts its rows there, README.md says how.", folder, pages.join(", ")))
                }
            };
            if let Some(m) = &mut o.make {
                m.told = true
            }
            (w.reply)(answer);
            None
        }
        Until::Wish => {
            let o = k.tabs[at].site.as_deref_mut()?;
            let is = o.wish.as_ref().map(|x| x.is.clone());
            let title = o.wish.as_ref().map(|x| x.title.clone()).unwrap_or_default();
            let end = match is {
                None => "The person closed your question: no page was made.".into(),
                Some(Stand::Asked) if late > SAYS => return {
                    (w.reply)(Answer::said(format!("The person has not answered yet: Kalka still asks them for {title:?}. No page is made so far. Go on with something else, or call create_site_page with the same name to wait again.")));
                    None
                },
                Some(Stand::Asked | Stand::Making) => return Some(w),
                Some(Stand::No) => "The person does not want this page. Do not ask again: go on without it.".into(),
                Some(Stand::Not(why)) => format!("The site did not make the page: {why}"),
                Some(Stand::Made(item)) => {
                    o.wish = None;
                    return look(k, Wait { what: Until::Made(Some(item)), since: Instant::now(), ..w });
                }
            };
            o.wish = None;
            (w.reply)(Answer::refused(end));
            None
        }
    }
}

// ---- the tools that change

fn drop_some(k: &mut Kalka, at: usize, who: Who, a: &Json, reply: Reply) {
    super::follow_in(k, at);
    let Some(o) = k.tabs[at].site.as_deref() else { return };
    let said: Vec<usize> = a["numbers"].as_array().into_iter().flatten().filter_map(|n| n.as_u64().or_else(|| n.as_str()?.trim().parse().ok())).map(|n| n as usize).collect();
    let all = each(&o.leaf.made);
    let named: Vec<&Edit> = said.iter().filter_map(|n| Some(&all.get(n.checked_sub(1)?)?.edit)).collect();
    // Lines of one list change as one.
    let made: Vec<Made> = o.leaf.made.iter().filter(|m| named.contains(&&m.edit)).cloned().collect();
    let n = named.len();
    if named.is_empty() || n != said.len() {
        return reply(Answer::refused(format!("numbers has to be those of get_site_changes, for the page that is open. Now:\n{}", prepared(o, &k.tabs[at].edit.doc))));
    }
    let done = with(k, who, |k, w| {
        let d = &mut k.tabs[at].edit.doc;
        let (rev, steps) = (d.rev(), d.steps());
        made.iter().for_each(|m| changes::take_back(d, m));
        d.without_last(|d| {
            if d.steps() > steps + 1 {
                d.reopen(steps)
            }
        });
        w.own(rev, d.rev());
        again(k, at, w)
    });
    let Some(()) = done else { return };
    let t = &k.tabs[at];
    let left = t.site.as_deref().map(|o| prepared(o, &t.edit.doc)).unwrap_or_default();
    reply(Answer::said(format!("{} taken back.\n{left}", count(n))))
}
fn layer(d: &Doc, a: &Json) -> Result<Id, String> {
    let id = word(a, "id");
    kalka_agent::layer_named(d, id).ok_or_else(|| format!("There is no layer {id:?}. find_nodes gives ids."))
}

fn bind(k: &mut Kalka, at: usize, who: Who, a: &Json, reply: Reply) {
    super::follow_in(k, at);
    let before = {
        let Tab { edit, site: Some(o), .. } = &mut k.tabs[at] else { return };
        let of = match layer(&edit.doc, a) {
            Ok(i) => i,
            Err(why) => return reply(Answer::refused(why)),
        };
        // The one it is in, or the only one it holds.
        let inside = || {
            let all: Vec<Id> = edit.doc.walk(of).filter(|i| changes::owner(&edit.doc, *i) == Some(*i)).take(2).collect();
            if let [one] = all[..] { Some(one) } else { None }
        };
        let Some(of) = changes::owner(&edit.doc, of).or_else(inside) else {
            return reply(Answer::refused("Nothing says where this element is on the site: it cannot show a field."));
        };
        let Some(b) = data::look(o, &edit.doc, of) else { return reply(Answer::refused("The site is busy. Try again in a moment.")) };
        let shows = data::now(&b, &edit.doc).map(String::from);
        let mut about = noun(&edit.doc, of);
        let is_picture = edit.doc.node(of).tag() == "img";
        about.push_str(&match (&shows, b.item.as_ref().and_then(|i| Some((i, o.leaf.page.parts.get(i)?)))) {
            (Some(f), Some((i, p))) => format!(" shows the field {f:?} of {:?} [{i}]", p.title),
            (Some(f), None) => format!(" shows the field {f:?}"),
            (None, _) if is_picture => " has a picture of its own".into(),
            (None, _) => " has words of its own".into(),
        });
        let can: Vec<String> = b.fields.iter().map(|f| format!("- {}", field(f, 80))).collect();
        let menu = match (can.is_empty(), b.frees) {
            (true, false) => "It can show no other field.".to_string(),
            (true, true) => "It can have words of its own again: field \"none\".".into(),
            (false, frees) => format!("It can show:\n{}{}", can.join("\n"), if frees { "\n- \"none\": words of its own" } else { "" }),
        };
        let wanted = word(a, "field");
        if wanted.is_empty() {
            return reply(Answer::said(format!("{about}. {menu}")));
        }
        let to = match b.fields.iter().find(|f| f.id == wanted).or_else(|| b.fields.iter().find(|f| f.name.eq_ignore_ascii_case(wanted))) {
            Some(f) => Some(f.id.clone()),
            None if wanted.eq_ignore_ascii_case("none") && b.frees => None,
            None => return reply(Answer::refused(format!("{about}. {wanted:?} is not for it. {menu}"))),
        };
        if to == shows {
            return reply(Answer::said(format!("{about} already.")));
        }
        edit.stop();
        edit.pick([of]);
        (o.bound, o.binds) = (Some(b), false);
        let from = changes::look_of(&edit.doc, of);
        let lines = edit.doc.walk(edit.body()).filter(|i| changes::owner(&edit.doc, *i) == Some(*i) && changes::look_of(&edit.doc, *i) == from).count();
        (stands(o), to, lines)
    };
    let (before, to, lines) = before;
    let done = with(k, who, |k, w| {
        let d = &k.tabs[at].edit.doc;
        let (rev, steps) = (d.rev(), d.steps());
        in_tab(k, at, |k| data::bind(k, to));
        if k.tabs[at].site.as_ref().is_some_and(|o| o.pictures.is_some()) {
            return None;
        }
        w.own(rev, k.tabs[at].edit.doc.rev());
        Some(weigh(k, at, w, &before, steps, true))
    });
    match done {
        Some(Some((note, false))) if lines > 1 => reply(Answer::said(format!("The {lines} lines of the list show it, each with its own content.\n{note}"))),
        // Its picture is on its way.
        Some(None) => wait(k, at, who, Until::Pictures(before, k.tabs[at].edit.doc.rev()), reply),
        Some(Some((note, failed))) => reply(Answer { text: note, failed, ..Answer::default() }),
        None => {}
    }
}

fn whole(k: &mut Kalka, at: usize, who: Who, a: &Json, reply: Reply) {
    super::follow_in(k, at);
    let Tab { edit, site: Some(o), .. } = &mut k.tabs[at] else { return };
    let mut colors = vec![];
    for (n, v) in a["colors"].as_object().into_iter().flatten() {
        let Some(i) = o.site.colors.iter().position(|c| c.id == *n || c.name.eq_ignore_ascii_case(n)) else {
            let all: Vec<&str> = o.site.colors.iter().map(|c| c.name.as_str()).collect();
            return reply(Answer::refused(if all.is_empty() { "This site names no color of its own. Give id and styles instead.".into() } else { format!("The site has no color {n:?}. It has {}.", all.join(", ")) }));
        };
        let Some(c) = v.as_str().and_then(|v| Rgba::parse(v.trim())) else { return reply(Answer::refused(format!("{v} is not a color, such as #1f5eff."))) };
        if super::variable(&o.site.colors[i].used).is_none() {
            return reply(Answer::refused(format!("{n:?} is not changed from here: the site does not say it in its pages.")));
        }
        colors.push((i, c))
    }
    let mut all = vec![];
    if !a["styles"].is_null() {
        let id = match layer(&edit.doc, a) {
            Ok(i) => i,
            Err(why) => return reply(Answer::refused(format!("styles needs id, one of the elements to change. {why}"))),
        };
        let kind = |i: Id| changes::piece(&o.leaf.page, &changes::look_of(&edit.doc, i)).map(|p| p.shared.clone()).filter(|s| !s.is_empty());
        let Some(kind) = changes::owner(&edit.doc, id).and_then(kind) else {
            return reply(Answer::refused("The site keeps the look of this element with it alone: nothing else follows it. Change those you want with one batch_update."));
        };
        all = changes::shared(&edit.doc, &o.leaf.page, edit.body()).remove(&kind).unwrap_or_default();
        o.everywhere.insert(kind);
        o.leaf.seen = None
    }
    if colors.is_empty() && all.is_empty() {
        return reply(Answer::refused("Give colors, or id and styles."));
    }
    let n = all.len();
    let done = work(k, at, who, true, |k, w| {
        let (rev, steps) = (k.tabs[at].edit.doc.rev(), k.tabs[at].edit.doc.steps());
        for (i, c) in &colors {
            in_tab(k, at, |k| paint(k, *i, *c, true))
        }
        if colors.len() > 1 {
            let d = &mut k.tabs[at].edit.doc;
            d.reopen(steps);
            d.commit()
        }
        w.own(rev, k.tabs[at].edit.doc.rev());
        if n == 0 {
            return Outcome::from("The page shows them.".to_string());
        }
        match run(&mut k.tabs[at], w, "batch_update", &json!({ "operations": [{ "id": a["id"], "styles": a["styles"] }] })) {
            Outcome::Done(a) if !a.failed => Outcome::from(if n > 1 { format!("The {n} of this kind on the page follow, and those of the other pages.") } else { "Those of the other pages follow.".into() }),
            o => o,
        }
    });
    end(k, done, reply)
}

/// What a piece of the page looks like, in values: its sheets are not in its HTML. Asked on a thread, which lays the page out.
fn looks(k: &Kalka, at: usize, a: &Json, reply: Reply) -> Reply {
    use kalka_agent::Desk as _;
    const LETTERS: [&str; 5] = ["font-family", "font-size", "font-weight", "line-height", "color"];
    const BOX: [&str; 9] = ["background-color", "background-image", "padding", "margin", "gap", "border", "border-radius", "box-shadow", "text-align"];
    let t = &k.tabs[at];
    let d = &t.edit.doc;
    let Some((id, board)) = layer(d, a).ok().and_then(|i| Some((i, d.artboard_of(i)?))) else { return reply };
    let of: Vec<(Id, String, bool)> = d.walk(id).filter(|i| d.is_layer(*i)).take(60).map(|i| (i, format!("{} <{}>", id_of(d, i), d.node(i).tag()), d.is_text_layer(i))).collect();
    // What the whole page has comes by itself, and a site may give its fonts names of its making.
    let ground = d.layers(board).next();
    let shot = kalka_canvas::Shot::at(d, board, t.load());
    Box::new(move |mut a: Answer| {
        if a.failed {
            return reply(a);
        }
        let work = move || {
            let names: Vec<&str> = LETTERS.into_iter().chain(BOX).collect();
            // A page that cannot be laid out still has its HTML.
            let read = std::panic::AssertUnwindSafe(|| shot.open().styles(&names));
            let all: HashMap<Id, Vec<String>> = std::panic::catch_unwind(read).unwrap_or_default().into_iter().collect();
            let mut met = std::collections::HashSet::new();
            let mut out = String::from("\nAs it looks:");
            let font = ground.and_then(|g| all.get(&g)?.first().cloned()).unwrap_or_default();
            for (id, name, says) in &of {
                let Some(v) = all.get(id) else { continue };
                let is_none = |v: &str| matches!(v, "" | "none" | "left" | "normal" | "0px" | "0" | "transparent" | "rgba(0, 0, 0, 0)" | "start" | "auto" | "normal normal") || v.starts_with("0px none") || v.split(' ').all(|p| p == "0px");
                let css: Vec<String> = names.iter().zip(v).enumerate().filter(|(i, (_, v))| (*says || *i >= LETTERS.len()) && !is_none(v) && (*i > 0 || **v != font)).map(|(_, (n, v))| format!("{n}: {}", Rgba::parse(v).filter(|_| v.starts_with("rgb")).map_or_else(|| short(v, 90), |c| c.css()))).collect();
                let css = css.join("; ");
                // The same again teaches nothing.
                if css.is_empty() || !met.insert(css.clone()) {
                    continue;
                }
                let _ = write!(out, "\n- {name} {css}");
                if met.len() == 8 {
                    break;
                }
            }
            if !met.is_empty() {
                a.text.push_str(&out)
            }
            reply(a)
        };
        let _ = kalka_here::thread::Builder::new().stack_size(kalka_canvas::STACK).spawn(work);
    })
}

// ---- what the person decides

fn new_page(k: &mut Kalka, at: usize, who: Who, a: &Json, reply: Reply) {
    let title = word(a, "name").to_string();
    if title.is_empty() {
        return reply(Answer::refused("name is missing: the title of the page."));
    }
    let by = name_of(k, who);
    let is_front = k.tab == at && !k.is_home();
    let Some(o) = k.tabs[at].site.as_deref_mut() else { return };
    let ways = send::ways(o);
    let wanted = word(a, "list");
    let Some((list, _)) = ways.iter().find(|w| w.0 == wanted || w.1.eq_ignore_ascii_case(wanted)).or(ways.first().filter(|_| wanted.is_empty())).cloned() else {
        let why = if ways.is_empty() { "The site does not let Kalka make a page. Tell the person to make an empty one there: you can then fill it.".to_string() } else { format!("There is no way {wanted:?} to make a page. There are {}.", ways.iter().map(|w| w.1.as_str()).collect::<Vec<_>>().join(", ")) };
        return reply(Answer::refused(why));
    };
    let is_there = |name: &str| name.trim().to_lowercase() == title.to_lowercase();
    if view::lines(o).iter().any(|l| is_there(l.name)) || o.titles.values().any(|n| is_there(n)) {
        return reply(Answer::refused(format!("The site has a page {title:?} already: open_site_page goes there.")));
    }
    // The same one, asked for before: it goes on from there.
    if o.wish.as_ref().is_none_or(|w| w.title != title) {
        if o.wish.as_ref().is_some_and(|w| w.is == Stand::Making) {
            return reply(Answer::refused("Another page is being made. Try again in a moment."));
        }
        o.wish = Some(Wish { title, list, by: by.clone(), is: Stand::Asked });
        let site = o.name();
        if !is_front {
            k.say_and_keep(Tone::Agent(k.agents.who_of(who.chat)), say("{0} asks for a new page on {1}.", &[&by, &site]))
        }
    }
    wait(k, at, who, Until::Wish, reply)
}
/// A design becomes a project: the person chooses its folder, on a card in Build.
fn project(k: &mut Kalka, at: usize, who: Who, a: &Json, reply: Reply) {
    let tab = &k.tabs[at];
    if tab.site.is_some() {
        return reply(Answer::refused("This is a site already, open in Build. A design is turned into a project from Design."));
    }
    let of = tab.care.id;
    // Asked before, it goes on from there.
    if let Some(i) = make::asked_for(k, of) {
        return wait(k, i, who, Until::Project, reply);
    }
    let d = &tab.edit.doc;
    let mut only = vec![];
    for n in a["ids"].as_array().into_iter().flatten().filter_map(|n| n.as_str()).chain(a["ids"].as_str()) {
        match kalka_agent::layer_named(d, n).filter(|i| d.is_artboard(*i)) {
            Some(i) => only.push(i),
            None => return reply(Answer::refused(format!("{n:?} is not a frame of this design. ids are frames, each a page of the project; without ids all of them are."))),
        }
    }
    let (by, name) = (name_of(k, who), tab.name());
    let is_front = k.tab == at || k.is_home();
    match make::start(k, at, &only, Some(by.clone())) {
        Err(why) => reply(Answer::refused(why)),
        Ok(i) => {
            if !is_front {
                k.say_and_keep(Tone::Agent(k.agents.who_of(who.chat)), say("{0} wants to turn “{1}” into a project. Choose its folder in Build.", &[&by, &name]))
            }
            wait(k, i, who, Until::Project, reply)
        }
    }
}
/// The person's answer.
pub(super) fn grant(k: &mut Kalka, yes: bool) {
    let Some(o) = k.site_mut() else { return };
    let (Some(p), pages, search) = (o.platform.clone(), super::first_list(&o.site).unwrap_or_default(), o.search.clone()) else { return };
    let is_busy = o.busy.is_some();
    let Some(w) = o.wish.as_mut().filter(|w| w.is == Stand::Asked) else { return };
    if !yes {
        w.is = Stand::No;
        return;
    }
    if is_busy {
        return;
    }
    w.is = Stand::Making;
    let (list, title) = (w.list.clone(), w.title.clone());
    super::begin(k, Doing::Creating, move |_, tell| {
        let item = tools::lock(&p).create(&list, &title)?.item;
        tell(Told::Waiting(tools::lock(&p).changes(false)?));
        super::briefs(&p, &pages, &search, tell)?;
        tell(Told::Wished(item, title));
        Ok(())
    })
}
/// It is there: it opens, for the agent to fill.
pub(super) fn made(k: &mut Kalka, at: usize, item: String, title: String) {
    let Some(o) = k.tabs[at].site.as_deref_mut() else { return };
    o.busy = None;
    o.titles.insert(item.clone(), title.clone());
    let site = o.way.id.clone();
    if let Some(w) = &mut o.wish {
        w.is = Stand::Made(item.clone())
    }
    k.on_sites.known.lock().unwrap_or_else(|e| e.into_inner()).insert((site, item.clone()), title);
    in_tab(k, at, |k| go(k, Some(item)));
    // Nobody waits any more: the question is closed all the same.
    let me = k.tabs[at].site.as_ref().map(|o| Arc::as_ptr(&o.me));
    if !k.on_sites.waits.iter().any(|w| Some(w.of.as_ptr()) == me)
        && let Some(o) = k.tabs[at].site.as_deref_mut()
    {
        o.wish = None
    }
}
fn review(k: &mut Kalka, at: usize, who: Who, reply: Reply) {
    super::follow_in(k, at);
    let is_front = k.tab == at && !k.is_home();
    let Some(o) = k.tabs[at].site.as_deref() else { return };
    let (n, name) = (o.count(), o.name());
    if n == 0 {
        return reply(Answer::refused("Nothing is prepared: there is nothing to show."));
    }
    let list = prepared(o, &k.tabs[at].edit.doc);
    if is_front {
        super::update(k, Msg::Review(true))
    } else {
        k.say_and_keep(Tone::Agent(k.agents.who_of(who.chat)), say("{0} is done. To review on {1}: {2}.", &[&name_of(k, who), &name, &tools::changes(n)]))
    }
    reply(Answer::said(format!("{}\n{list}", if is_front { "The person sees them, before and after." } else { "The person looks at something else: Kalka tells them that it is ready." })))
}
