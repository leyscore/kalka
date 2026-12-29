// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Running a tool: who asks, on which document, and what comes back.
use crate::live::Draft;
use crate::studio::{Shoot, Studio};
use crate::{catalog, components, id_of, launch, layer_named, interactions, motion, read, screens, variables, write};
use kalka_canvas::Load;
use kalka_doc::{Change, Doc, Id, name};
use kalka_gfx::Rect;
use serde_json::{Map, Value};

/// The document an agent works on, as the window holds it.
pub trait Desk {
    fn doc(&self) -> &Doc;
    fn doc_mut(&mut self) -> &mut Doc;
    fn page(&self) -> usize;
    fn open_page(&mut self, page: usize);
    fn picked(&self) -> &[Id];
    fn pick(&mut self, ids: Vec<Id>);
    /// Where a layer is on the canvas, as last laid out.
    fn rect_of(&self, id: Id) -> Option<Rect>;
    /// Brings layers into view.
    fn show(&mut self, ids: &[Id]);
    /// The document's files, for a picture.
    fn load(&self) -> Load;
    /// When it is a page of a site made elsewhere: which one, and how it stands, in a few lines.
    fn site(&self) -> Option<String> {
        None
    }
}

/// An agent at work in a document.
#[derive(Default, Debug)]
pub struct Worker {
    /// What it says it is doing.
    pub doing: String,
    /// The layers it is building.
    pub on: Vec<Id>,
    /// The sections it announced and their heights, until they are written.
    pub plan: Vec<(String, f32)>,
    /// What other agents build now, and who: it cannot change these.
    pub taken: Vec<(Id, String)>,
    /// Each step of its own: it takes back no one else's.
    pub(crate) steps: Vec<Own>,
    made: Vec<Id>,
    /// How many steps there were when the person was last told what it wrote.
    told: usize,
    /// The artboards it wrote in, until the person is told: the last one at the end.
    pub wrote: Vec<Id>,
    pub(crate) undone: Vec<Own>,
    /// What is drawn of calls still being written.
    pub(crate) drafts: Vec<Draft>,
    /// The last design that was ended, by its call if it was drawn before and by its HTML: news of its
    /// writing may still come after it.
    pub(crate) ended: (String, String),
    /// The call that runs ends this design: the number of its steps, and the document before it.
    pub(crate) joins: Option<(u64, u64)>,
    /// Another page came in the place of the one it knew: the ids it has are those of layers that went.
    pub stale: bool,
}

/// The document's revision before and after a step, and whose it is for `Doc::commit_as`.
#[derive(Clone, Debug)]
pub(crate) struct Own {
    pub from: u64,
    pub to: u64,
    pub by: u64,
    /// The artboards it changed.
    pub on: Vec<Id>,
}

#[derive(Clone, Default, Debug, PartialEq)]
pub struct Answer {
    pub text: String,
    /// JPEG files.
    pub pictures: Vec<Vec<u8>>,
    pub failed: bool,
}
impl Answer {
    pub fn said(text: impl Into<String>) -> Answer {
        Answer { text: text.into(), ..Answer::default() }
    }
    pub fn refused(why: impl Into<String>) -> Answer {
        Answer { text: why.into(), failed: true, ..Answer::default() }
    }
}

pub enum Outcome {
    Done(Answer),
    /// The document is as asked; the answer needs a picture, for [`crate::Studio`].
    Look(Shoot),
}
impl From<String> for Outcome {
    fn from(s: String) -> Outcome {
        Outcome::Done(Answer::said(s))
    }
}

/// Runs a tool and gives its answer, later and from another thread when it needs a picture.
pub fn do_it(desk: &mut dyn Desk, w: &mut Worker, studio: &mut Studio, name: &str, args: &Value, answer: impl FnOnce(Answer) + Send + 'static) {
    match run(desk, w, name, args) {
        Outcome::Done(a) => answer(a),
        Outcome::Look(s) => studio.take(s, answer),
    }
}

/// Runs a tool. What it changes is one step of undo, all or nothing.
pub fn run(desk: &mut dyn Desk, w: &mut Worker, name: &str, args: &Value) -> Outcome {
    let none = Map::new();
    let a = Args(args.as_object().unwrap_or(&none));
    if name == catalog::RUN {
        let Ok(inner) = a.text("name") else { return Outcome::Done(Answer::refused("name is missing: the tool to run.")) };
        return if inner == catalog::RUN { Outcome::Done(Answer::refused("run_tool cannot run itself.")) } else { run(desk, w, inner, a.0.get("arguments").unwrap_or(&Value::Null)) };
    }
    let Some(tool) = catalog::named(name) else { return Outcome::Done(Answer::refused(format!("There is no tool {name}. find_tools finds them."))) };
    if tool.step.is_empty() {
        return go(desk, w, name, &a).unwrap_or_else(|why| Outcome::Done(Answer::refused(why)));
    }
    let from = desk.doc().rev();
    let start = desk.doc().cursor();
    desk.doc_mut().begin(tool.step);
    let did = go(desk, w, name, &a).and_then(|o| trespass(desk.doc(), start, &w.taken).map_or(Ok(o), Err));
    let joins = w.joins.take();
    match did {
        Ok(o) => {
            let on = boards(desk.doc(), start);
            desk.doc_mut().commit_as(joins.map_or(0, |j| j.0));
            let from = joins.map_or(from, |j| j.1);
            if desk.doc().rev() != from {
                on.iter().for_each(|b| w.note(*b));
                w.steps.push(Own { from, to: desk.doc().rev(), by: joins.map_or(0, |j| j.0), on });
                w.undone.clear()
            }
            o
        }
        Err(why) => {
            desk.doc_mut().cancel();
            if let Some((by, _)) = joins {
                desk.doc_mut().take_back(by);
            }
            Outcome::Done(Answer::refused(why))
        }
    }
}

/// The artboards something was written in since. Its place on the canvas, its name and the ids layers are given
/// say nothing of what is in one: seven frames put in line are not seven frames to look at again.
fn boards(d: &Doc, since: kalka_doc::Cursor) -> Vec<Id> {
    let (mut all, mut last) = (vec![], None);
    for c in d.changes_since(since) {
        let at = match *c {
            Change::Attr(_, name::KALKA_ID | name::KALKA_NAME) => continue,
            Change::Attr(i, _) | Change::Text(i) => i,
            Change::Inserted { node, .. } => node,
            Change::Removed { parent, .. } => parent,
            _ => continue,
        };
        // Many in a row have the same parent.
        let from = d.parent(at).filter(|_| !d.is_artboard(at)).unwrap_or(at);
        if last.replace(from) != Some(from)
            && let Some(b) = d.artboard_of(from)
            && !all.contains(&b)
        {
            all.push(b)
        }
    }
    all
}
/// Whose work was changed since, when it is another agent's.
fn trespass(d: &Doc, since: kalka_doc::Cursor, taken: &[(Id, String)]) -> Option<String> {
    if taken.is_empty() {
        return None;
    }
    let (id, who) = d.changes_since(since).iter().find_map(|c| {
        let at = match *c {
            Change::Attr(i, _) | Change::Text(i) | Change::Placed(i) => i,
            Change::Inserted { parent, .. } => parent,
            Change::Removed { node, .. } if taken.iter().any(|t| t.0 == node) => node,
            Change::Removed { parent, .. } => parent,
            _ => return None,
        };
        taken.iter().find(|t| t.0 == at || d.is_inside(at, t.0))
    })?;
    Some(format!("{who} is building {:?} now, so nothing was changed. Work elsewhere, or tell the person.", d.layer_name(*id)))
}

fn go(desk: &mut dyn Desk, w: &mut Worker, name: &str, a: &Args) -> Result<Outcome, String> {
    Ok(match name {
        "get_design_guide" => read::guide(desk, a)?.into(),
        "get_page_tree" => read::tree(desk, a)?.into(),
        "get_selection" => read::selection(desk).into(),
        "get_html" => read::html(desk, a)?.into(),
        "get_node" => read::node(desk, a)?.into(),
        "find_nodes" => read::find(desk, a)?.into(),
        "list_pages" => read::pages(desk).into(),
        "list_variables" => variables::list(desk.doc(), a)?.into(),
        "get_project_memory" => match kalka_notes::memory::told(desk.doc()) {
            s if s.is_empty() => "Nobody wrote anything of this project yet.".to_string(),
            s => s,
        }
        .into(),
        "get_css_classes" => variables::classes(desk.doc()).into(),
        "get_screenshot" => Outcome::Look(read::screenshot(desk, a, false)?),
        "check_design" => Outcome::Look(read::screenshot(desk, a, true)?),
        "find_tools" => catalog::find(a.text("query")?).into(),

        "write_html" => write::html(desk, w, a)?,
        "edit_html" => write::edit(desk, w, a)?.into(),
        "batch_update" => write::batch(desk, w, a)?.into(),
        "delete_node" => write::delete(desk, a)?.into(),
        "clone_node" => write::copy(desk, w, a)?.into(),
        "reparent_node" => write::put_in(desk, a)?.into(),
        "set_variable" => variables::set(desk.doc_mut(), a)?.into(),
        "delete_variables" => variables::delete(desk.doc_mut(), a)?.into(),
        "import_tokens" => variables::import(desk.doc_mut(), a)?.into(),
        "update_css_class" => variables::set_class(desk.doc_mut(), a)?.into(),
        "create_page" => write::new_page(desk, a)?.into(),
        "change_page" => write::change_page(desk, a)?.into(),

        "get_components" => components::read(desk, a)?.into(),
        "write_component" => components::write(desk, w, a)?.into(),
        "use_component" => components::place(desk, w, a)?.into(),

        "link_screens" => screens::link(desk, a)?.into(),
        "get_screen_links" => screens::links(desk).into(),
        "animate_layers" => motion::animate(desk, a)?.into(),
        "get_animations" => motion::read(desk, a)?.into(),
        "set_interactions" => interactions::set(desk, a)?.into(),
        "get_interactions" => interactions::read(desk, a)?.into(),
        "get_launch_details" => launch::told(desk).into(),
        "set_launch_details" => launch::set(desk, a)?.into(),

        "switch_page" => {
            let said = a.text("page")?;
            let i = desk.doc().pages().iter().position(|p| p.id == said || p.name == said).ok_or_else(|| format!("There is no page {said}. list_pages has them."))?;
            desk.open_page(i);
            read::state(desk).into()
        }
        "select_nodes" => {
            let ids = a.layers(desk.doc(), "ids")?;
            desk.pick(ids);
            "Selected.".to_string().into()
        }
        "viewport_zoom_to_fit" => {
            let ids = if a.has("ids") { a.layers(desk.doc(), "ids")? } else { desk.doc().layers(desk.doc().pages()[desk.page()].body).collect() };
            desk.show(&ids);
            "In view.".to_string().into()
        }
        "undo" | "redo" => {
            let back = name == "undo";
            let (from, to) = if back { (&mut w.steps, &mut w.undone) } else { (&mut w.undone, &mut w.steps) };
            let now = desk.doc().rev();
            if from.last().is_none_or(|l| l.to != now) {
                return Err(if from.is_empty() { format!("You have nothing to {name}.") } else { "The person changed the document since: only they can take that back.".into() });
            }
            let d = desk.doc_mut();
            let label = if back { d.undo() } else { d.redo() }.ok_or("There is nothing left.")?;
            let gone = from.pop();
            let on = gone.as_ref().map_or(vec![], |g| g.on.clone());
            // The step before is on top again, under a new revision, unless the person's came between. Of two
            // designs written in one go, the second begins before the first ends.
            if let Some(l) = from.last_mut()
                && gone.is_some_and(|g| g.from == l.to || g.from < l.to && back && l.by != 0 && d.last_by() == l.by)
            {
                l.to = d.rev()
            }
            to.push(Own { from: now, to: d.rev(), by: 0, on: on.clone() });
            if back { w.unwrite(&on) } else { on.into_iter().for_each(|b| w.note(b)) }
            format!("{}: {label}", if back { "Taken back" } else { "Done again" }).into()
        }
        "set_status" => {
            w.doing = a.text("text")?.chars().take(120).collect();
            "Shown.".to_string().into()
        }
        "plan_sections" => {
            let list = a.0.get("sections").and_then(Value::as_array).ok_or("sections is missing.")?;
            w.plan = list.iter().take(40).filter_map(|s| Some((s.get("name")?.as_str()?.to_string(), s.get("height")?.as_f64()?.clamp(1.0, 20_000.0) as f32))).collect();
            "Shown.".to_string().into()
        }
        "finish_working_on_nodes" => {
            if a.has("node_ids") {
                let ids = a.layers(desk.doc(), "node_ids")?;
                w.on.retain(|o| !ids.contains(o))
            } else {
                w.rest()
            }
            "Done.".to_string().into()
        }
        _ => return Err(format!("There is no tool {name}.")),
    })
}

impl Worker {
    pub fn is_working(&self) -> bool {
        !self.on.is_empty() || !self.doing.is_empty()
    }
    /// How many steps of its own are in the document.
    pub fn steps(&self) -> usize {
        self.steps.len()
    }
    /// Takes its steps back, or does them again, until there are `to`. False when it cannot go so far:
    /// the person changed the document since.
    pub fn go_to(&mut self, desk: &mut dyn Desk, to: usize) -> bool {
        while self.steps.len() != to {
            let (was, name) = (self.steps.len(), if self.steps.len() > to { "undo" } else { "redo" });
            run(desk, self, name, &Value::Null);
            if self.steps.len() == was {
                return false;
            }
        }
        true
    }
    /// The document went from one revision to another by something beside the design, such as a note on it:
    /// its own steps can still be taken back.
    pub fn pass_over(&mut self, from: u64, to: u64) {
        for l in [&mut self.steps, &mut self.undone] {
            if let Some(s) = l.last_mut().filter(|s| s.to == from) {
                s.to = to
            }
        }
    }
    /// Another page is in the place of the one it worked on: nothing it did there can be taken back from here.
    pub fn start_over(&mut self) {
        *self = Worker { stale: true, ..Worker::default() }
    }
    /// Goes over its last step again, made when there were `steps` of them: `f` changes it and says whether it
    /// stays. One that does not stay leaves no trace.
    pub fn mend(&mut self, d: &mut Doc, steps: usize, f: impl FnOnce(&mut Doc) -> bool) {
        let Some(l) = self.steps.last().cloned().filter(|l| l.to == d.rev()) else { return };
        // What was written a piece at a time was already a step before the call that ended it.
        d.reopen(if l.by == 0 { steps } else { d.steps().saturating_sub(1) });
        if !d.is_editing() {
            return;
        }
        if f(d) {
            d.commit_as(l.by);
            if let Some(s) = self.steps.last_mut() {
                s.to = d.rev()
            }
            return;
        }
        d.cancel();
        self.steps.pop();
        if let Some(s) = self.steps.last_mut().filter(|s| s.to == l.from) {
            s.to = d.rev()
        }
        self.unwrite(&l.on)
    }
    pub(crate) fn rest(&mut self) {
        self.on.clear();
        self.plan.clear();
        self.doing.clear()
    }
    /// What the app adds for it: one step like its own, taken back with them.
    pub fn add<D: Desk>(&mut self, desk: &mut D, f: impl FnOnce(&mut D)) {
        let from = desk.doc().rev();
        f(desk);
        self.own(from, desk.doc().rev())
    }
    /// The same for a step that was done already, between these two revisions.
    pub fn own(&mut self, from: u64, to: u64) {
        if to != from {
            self.steps.push(Own { from, to, by: 0, on: vec![] });
            self.undone.clear()
        }
    }
    /// The layers it wrote or copied since this was last asked.
    pub fn made(&mut self) -> Vec<Id> {
        std::mem::take(&mut self.made)
    }
    /// The same, still to be asked.
    pub fn making(&self) -> &[Id] {
        &self.made
    }
    /// What it wrote since this was last asked, for the person.
    pub fn tell(&mut self) -> Vec<Id> {
        self.told = self.steps.len();
        std::mem::take(&mut self.wrote)
    }
    /// A step that changed these went: those no other step of the same work changed were not written in after all.
    pub(crate) fn unwrite(&mut self, on: &[Id]) {
        self.told = self.told.min(self.steps.len());
        let left = &self.steps[self.told..];
        self.wrote.retain(|b| !on.contains(b) || left.iter().any(|s| s.on.contains(b)))
    }
    pub(crate) fn note(&mut self, board: Id) {
        self.wrote.retain(|w| *w != board);
        self.wrote.push(board)
    }
    pub(crate) fn at_work_on(&mut self, id: Id) {
        if !self.made.contains(&id) {
            self.made.push(id)
        }
        if !self.on.contains(&id) {
            self.on.push(id)
        }
    }
}

/// What a tool is given.
pub(crate) struct Args<'a>(pub &'a Map<String, Value>);
impl<'a> Args<'a> {
    pub fn has(&self, k: &str) -> bool {
        self.0.get(k).is_some_and(|v| !v.is_null())
    }
    pub fn text(&self, k: &str) -> Result<&'a str, String> {
        self.0.get(k).and_then(Value::as_str).ok_or_else(|| format!("{k} is missing: it is a text."))
    }
    pub fn text_or(&self, k: &str) -> &'a str {
        self.0.get(k).and_then(Value::as_str).unwrap_or("")
    }
    pub fn number(&self, k: &str) -> Option<f32> {
        let v = self.0.get(k)?;
        v.as_f64().or_else(|| v.as_str()?.trim().parse().ok()).map(|n| n as f32).filter(|n| n.is_finite() && n.abs() < 1e7)
    }
    pub fn yes(&self, k: &str) -> bool {
        self.0.get(k).is_some_and(|v| v == &Value::Bool(true) || v.as_str() == Some("true"))
    }
    pub fn layer(&self, d: &Doc, k: &str) -> Result<Id, String> {
        find_layer(d, self.text(k)?)
    }
    /// A list of ids; one alone counts for a list.
    pub fn layers(&self, d: &Doc, k: &str) -> Result<Vec<Id>, String> {
        match self.0.get(k) {
            Some(Value::Array(l)) => l.iter().map(|v| find_layer(d, v.as_str().unwrap_or(""))).collect(),
            Some(Value::String(s)) => Ok(vec![find_layer(d, s)?]),
            _ => Err(format!("{k} is missing: a list of layer ids.")),
        }
    }
}

pub(crate) fn find_layer(d: &Doc, id: &str) -> Result<Id, String> {
    layer_named(d, id).ok_or_else(|| format!("There is no layer {id:?}. get_page_tree and find_nodes give ids."))
}
/// A layer by its id, or by a name only one layer of the page has, an empty one first.
pub fn find_by_name(desk: &dyn Desk, said: &str) -> Result<Id, String> {
    let d = desk.doc();
    if let Some(i) = layer_named(d, said) {
        return Ok(i);
    }
    let all: Vec<Id> = d.walk(d.pages()[desk.page()].body).filter(|i| d.attr(*i, kalka_doc::name::KALKA_NAME) == said).collect();
    let empty: Vec<Id> = all.iter().copied().filter(|i| d.children(*i).next().is_none()).collect();
    match (&all[..], &empty[..]) {
        ([one], _) | (_, [one]) => Ok(*one),
        ([], _) => Err(format!("There is no layer {said:?}. find_nodes finds one by name or text.")),
        _ => Err(format!("{} layers are named {said:?}. Give an id: {}.", all.len(), all.iter().take(6).map(|i| id_of(d, *i)).collect::<Vec<_>>().join(", "))),
    }
}
