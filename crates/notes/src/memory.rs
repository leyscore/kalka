// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a project says of itself: its brief, its rules, what was decided, its references and how its
//! components are used. Kept in the document's `projectMemory` as the official app keeps it, so that agents
//! follow it. Undoing a change of the design does not take it back.
use crate::thread::{put, words};
use kalka_doc::Doc;
use kalka_files::ROOT_PROPS;
use kalka_style::props::{Members, text_of};
use serde_json::{Value, json};

const MEMORY: &str = "projectMemory";
const MOST: usize = 2000;
/// The decisions agents are told, the last ones.
const TOLD: usize = 20;
/// The questions of the brief, and what they ask.
pub const BRIEF: [(&str, &str); 3] = [("audience", "Who it is for"), ("problem", "The problem it solves"), ("goal", "What it should make them do")];
/// What is said of using a component.
const USES: [(&str, &str); 3] = [("when", "use it"), ("avoid", "avoid"), ("accessibility", "accessibility")];

/// A list of the memory.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum List {
    Rules,
    Decisions,
    References,
}
impl List {
    fn name(self) -> &'static str {
        match self {
            List::Rules => "rules",
            List::Decisions => "decisions",
            List::References => "references",
        }
    }
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Decision {
    pub id: String,
    pub title: String,
    pub chosen: String,
    pub rejected: Vec<String>,
    pub why: String,
    /// The `data-kalka-id` of the frames it is about.
    pub layers: Vec<String>,
    /// Where it was taken: `review`, `versions`, `compare`, `agent` or `person`.
    pub source: String,
    pub by: String,
    /// Milliseconds since 1970.
    pub at: i64,
}
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Reference {
    pub id: String,
    /// `site`, `image` or `link`.
    pub kind: String,
    pub title: String,
    pub address: String,
}
/// What was taken off a list, to put it back where it was.
#[derive(Clone, Debug)]
pub struct Taken {
    list: List,
    at: usize,
    item: Value,
}
impl Taken {
    pub fn list(&self) -> List {
        self.list
    }
}

fn root(d: &Doc) -> Members {
    serde_json::from_str(&d.text_file(ROOT_PROPS)).unwrap_or_default()
}
fn memory(d: &Doc) -> Members {
    root(d).get(MEMORY).and_then(Value::as_object).cloned().unwrap_or_default()
}
fn keep(d: &mut Doc, m: Members) {
    let mut r = root(d);
    put(&mut r, MEMORY, (!m.is_empty()).then(|| m.into()));
    d.read_text_file(ROOT_PROPS, &Value::Object(r).to_string());
    d.mark_unsaved()
}
/// A list as it is in the file: what is not known here stays.
fn items(m: &Members, l: List) -> Vec<Value> {
    m.get(l.name()).and_then(Value::as_array).cloned().unwrap_or_default()
}
fn change(d: &mut Doc, l: List, f: impl FnOnce(&mut Vec<Value>)) {
    let mut m = memory(d);
    let mut all = items(&m, l);
    f(&mut all);
    put(&mut m, l.name(), (!all.is_empty()).then(|| all.into()));
    keep(d, m)
}
fn cut(s: &str, most: usize) -> String {
    s.trim().chars().take(most).collect()
}
fn members(v: Option<&Value>) -> Members {
    v.and_then(Value::as_object).cloned().unwrap_or_default()
}

/// An answer of the brief, by its key in [`BRIEF`].
pub fn brief(d: &Doc, key: &str) -> String {
    text_of(&members(memory(d).get("brief")), key).into()
}
pub fn set_brief(d: &mut Doc, key: &str, text: &str) {
    let text = cut(text, MOST);
    if brief(d, key) == text {
        return;
    }
    let mut m = memory(d);
    let mut b = members(m.get("brief"));
    put(&mut b, key, (!text.is_empty()).then(|| text.into()));
    put(&mut m, "brief", (!b.is_empty()).then(|| b.into()));
    keep(d, m)
}

/// Each rule and its id, the oldest first.
pub fn rules(d: &Doc) -> Vec<(String, String)> {
    items(&memory(d), List::Rules).iter().filter_map(Value::as_object).map(|r| (text_of(r, "id").into(), text_of(r, "text").into())).collect()
}
/// False when it says nothing, or is there already.
pub fn add_rule(d: &mut Doc, text: &str, at: i64) -> bool {
    let text = cut(text, MOST);
    if text.is_empty() || rules(d).iter().any(|r| r.1.to_lowercase() == text.to_lowercase()) {
        return false;
    }
    let id = d.fresh_id();
    change(d, List::Rules, |l| l.push(json!({ "id": id, "text": text, "at": at })));
    true
}

/// The oldest first.
pub fn decisions(d: &Doc) -> Vec<Decision> {
    let one = |v: &Value| {
        let m = v.as_object()?;
        let word = |k: &str| text_of(m, k).to_string();
        Some(Decision {
            id: word("id"),
            title: word("title"),
            chosen: word("chosen"),
            rejected: words(m.get("rejected")),
            why: word("why"),
            layers: words(m.get("nodeIds")),
            source: word("source"),
            by: word("by"),
            at: m.get("at").and_then(Value::as_f64).unwrap_or(0.0) as i64,
        })
    };
    items(&memory(d), List::Decisions).iter().filter_map(one).collect()
}
pub fn decide(d: &mut Doc, x: &Decision) {
    let mut v = json!({ "id": x.id, "title": cut(&x.title, 200), "chosen": cut(&x.chosen, 400), "rejected": x.rejected, "nodeIds": x.layers, "source": x.source, "by": x.by, "at": x.at });
    if !x.why.trim().is_empty() {
        v["why"] = cut(&x.why, MOST).into()
    }
    change(d, List::Decisions, |l| l.push(v))
}

pub fn references(d: &Doc) -> Vec<Reference> {
    let one = |m: &Members| Reference { id: text_of(m, "id").into(), kind: text_of(m, "kind").into(), title: text_of(m, "title").into(), address: text_of(m, "url").into() };
    items(&memory(d), List::References).iter().filter_map(Value::as_object).map(one).collect()
}
/// Keeps the address of a page to look at. False when it is there already.
pub fn add_link(d: &mut Doc, title: &str, address: &str, at: i64) -> bool {
    if references(d).iter().any(|r| r.address == address) {
        return false;
    }
    let id = d.fresh_id();
    change(d, List::References, |l| l.push(json!({ "id": id, "kind": "link", "title": cut(title, 200), "url": address, "at": at })));
    true
}

/// Changes what an item says: the `text` of a rule, the `why` of a decision. Nothing takes that away.
pub fn say(d: &mut Doc, l: List, id: &str, key: &str, text: &str) {
    let text = cut(text, MOST);
    let differs = |v: &Value| v["id"] == id && v[key].as_str().unwrap_or("") != text;
    if !items(&memory(d), l).iter().any(differs) {
        return;
    }
    change(d, l, |all| {
        if let Some(m) = all.iter_mut().find(|v| v["id"] == id).and_then(Value::as_object_mut) {
            put(m, key, (!text.is_empty()).then(|| text.into()))
        }
    })
}
pub fn take(d: &mut Doc, l: List, id: &str) -> Option<Taken> {
    let at = items(&memory(d), l).iter().position(|v| v["id"] == id)?;
    let mut item = Value::Null;
    change(d, l, |all| item = all.remove(at));
    Some(Taken { list: l, at, item })
}
pub fn put_back(d: &mut Doc, t: Taken) {
    change(d, t.list, |all| {
        if !all.iter().any(|v| v["id"] == t.item["id"]) {
            all.insert(t.at.min(all.len()), t.item)
        }
    })
}

/// Says how a component is meant to be used.
fn set_use(d: &mut Doc, component: &str, said: &Value) {
    let mut m = memory(d);
    let mut all = members(m.get("components"));
    let mut u = members(all.get(component));
    for (key, _) in USES {
        if let Some(s) = said[key].as_str() {
            put(&mut u, key, (!s.trim().is_empty()).then(|| cut(s, MOST).into()))
        }
    }
    put(&mut all, component, (!u.is_empty()).then(|| u.into()));
    put(&mut m, "components", (!all.is_empty()).then(|| all.into()));
    keep(d, m)
}

/// All of it as agents read it; `""` when nobody wrote any.
pub fn told(d: &Doc) -> String {
    let m = memory(d);
    if m.is_empty() {
        return String::new();
    }
    let mut out = String::new();
    let mut part = |title: &str, lines: Vec<String>| {
        if !lines.is_empty() {
            out.push_str(&format!("{}## {title}\n{}", if out.is_empty() { "" } else { "\n" }, lines.iter().map(|l| format!("- {l}\n")).collect::<String>()))
        }
    };
    let b = members(m.get("brief"));
    part("Brief", BRIEF.iter().filter(|(k, _)| !text_of(&b, k).is_empty()).map(|(k, asks)| format!("{asks}: {}", text_of(&b, k))).collect());
    part("Rules", rules(d).into_iter().map(|r| r.1).collect());
    let all = decisions(d);
    let decided = |x: &Decision| {
        let mut s = x.title.clone();
        if x.chosen != x.title {
            s.push_str(&format!(": {}", x.chosen))
        }
        if !x.rejected.is_empty() {
            s.push_str(&format!(". Not wanted: {}", x.rejected.join("; ")))
        }
        if !x.why.is_empty() {
            s.push_str(&format!(". Why: {}", x.why))
        }
        s
    };
    part("Decided", all[all.len().saturating_sub(TOLD)..].iter().map(decided).collect());
    part("References", references(d).into_iter().map(|r| if r.address.is_empty() { r.title } else { format!("{}: {}", r.title, r.address) }).collect());
    let used = |(id, u): (&String, &Value)| {
        let u = u.as_object()?;
        let said: Vec<String> = USES.iter().filter(|(k, _)| !text_of(u, k).is_empty()).map(|(k, w)| format!("{w}: {}", text_of(u, k))).collect();
        Some(format!("{} ({id}), {}", d.layer_name(d.by_kalka_id(id)?), said.join("; ")))
    };
    part("How components are used", members(m.get("components")).iter().filter_map(used).collect());
    out
}

/// Writes what an agent was told to keep, in the words of the tool `update_project_memory`. All or nothing.
pub fn learn(d: &mut Doc, args: &Value, by: &str, at: i64) -> Result<String, String> {
    let list = |v: &Value| -> Vec<String> {
        match v {
            Value::String(s) => vec![s.clone()],
            v => words(Some(v)),
        }
    };
    let decision = &args["decision"];
    let of = |k: &str| decision[k].as_str().unwrap_or("").trim().to_string();
    if !decision.is_null() && (of("title").is_empty() || of("chosen").is_empty()) {
        return Err("A decision needs a title and what was chosen.".into());
    }
    let u = &args["component_usage"];
    let component = u["component_id"].as_str().unwrap_or("");
    if !u.is_null() && d.by_kalka_id(component).is_none() {
        return Err(format!("There is no component {component:?}: component_id is the id of its layer."));
    }
    let mut done = vec![];
    for (key, _) in BRIEF {
        if let Some(s) = args["brief"][key].as_str().filter(|s| cut(s, MOST) != brief(d, key)) {
            set_brief(d, key, s);
            done.push(format!("brief, {key}"))
        }
    }
    let added = list(&args["add_rules"]).iter().filter(|r| add_rule(d, r, at)).count();
    if added > 0 {
        done.push(format!("{added} rules"))
    }
    if !decision.is_null() {
        let id = d.fresh_id();
        decide(d, &Decision { id, title: of("title"), chosen: of("chosen"), rejected: list(&decision["rejected"]), why: of("why"), layers: list(&decision["node_ids"]), source: "agent".into(), by: by.into(), at });
        done.push("the decision".into())
    }
    if !u.is_null() {
        set_use(d, component, u);
        done.push("the use of the component".into())
    }
    Ok(if done.is_empty() { "Nothing new: the project says that already.".into() } else { format!("Kept: {}.", done.join("; ")) })
}

#[test]
fn a_decision_goes_beside_what_the_file_already_knows() {
    let mut d = Doc::new();
    d.read_text_file(ROOT_PROPS, r#"{"z":1,"projectMemory":{"rules":[{"id":"a","text":"Calm"}]}}"#);
    decide(&mut d, &Decision { id: "d".into(), title: "Review".into(), chosen: "Keep it".into(), at: 4, ..Decision::default() });
    assert!(decisions(&d).len() == 1 && decisions(&d)[0].chosen == "Keep it" && !d.is_saved() && !d.can_undo());
    let t = take(&mut d, List::Decisions, "d").unwrap();
    assert_eq!(&*d.text_file(ROOT_PROPS), r#"{"z":1,"projectMemory":{"rules":[{"id":"a","text":"Calm"}]}}"#);
    put_back(&mut d, t.clone());
    put_back(&mut d, t);
    assert_eq!(decisions(&d).len(), 1)
}
#[test]
fn an_agent_keeps_what_it_is_told_and_reads_it_back() {
    let mut d = Doc::new();
    assert_eq!(told(&d), "");
    let all = json!({ "brief": { "audience": "Bike shops", "goal": "Book a repair" }, "add_rules": ["Real prices", "real prices", " "], "decision": { "title": "Titles", "chosen": "Inter", "rejected": ["Geist"] } });
    assert_eq!(learn(&mut d, &all, "Pebble", 1).unwrap(), "Kept: brief, audience; brief, goal; 1 rules; the decision.");
    assert_eq!(told(&d), "## Brief\n- Who it is for: Bike shops\n- What it should make them do: Book a repair\n\n## Rules\n- Real prices\n\n## Decided\n- Titles: Inter. Not wanted: Geist\n");
    let was = d.text_file(ROOT_PROPS).to_string();
    assert!(learn(&mut d, &json!({ "add_rules": ["Another"], "decision": { "title": "x" } }), "", 2).is_err());
    assert!(learn(&mut d, &json!({ "brief": { "audience": "Bike shops" } }), "", 2).unwrap().starts_with("Nothing new"));
    assert_eq!(&*d.text_file(ROOT_PROPS), was);
    set_brief(&mut d, "audience", "");
    set_brief(&mut d, "goal", " ");
    let first = rules(&d)[0].0.clone();
    say(&mut d, List::Rules, &first, "text", "Real prices, in euros");
    assert!(!d.text_file(ROOT_PROPS).contains("brief") && told(&d).contains("in euros"));
    assert!(add_link(&mut d, "stripe.com", "https://stripe.com", 3) && !add_link(&mut d, "stripe.com", "https://stripe.com", 3))
}
