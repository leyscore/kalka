// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The interactions of a page once it is a web site: what a link, a window or a rule of the sheet cannot say. A layer
//! says what it does in `data-does`, and `play.js`, that ends the script of the controls, does it.
//!
//! An instance that becomes another variant is written once: the sheet says how it looks in each, going by
//! `data-variant`, and what only one of them holds is there from the start, hidden in the others.
use super::act::{Window, is_seen_in, pressable, wear_as};
use crate::html::Web;
use crate::markup::slug;
use kalka_doc::{Doc, Id, NONE, Name};
use kalka_element::is_value;
use kalka_parts::variables::{VariableKind, Variables, resolve};
use kalka_parts::{component_of, is_instance, set_of, swap};
use kalka_proto::links::aim;
use kalka_proto::model::{self, Action, Do, On, Reaction, every};
use kalka_proto::motion::{self, Preset};
use kalka_proto::player::is_property;
use kalka_proto::{Move, Play, Run, Transition, expr};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap, HashSet};

pub(super) const SCRIPT: &str = include_str!("play.js");
/// What waits for an interaction stays at its start; without scripts nothing would start it.
const HELD: &str = "@media (scripting: enabled) {\n  [data-held],\n  [data-held] [data-piece] {\n    animation-play-state: paused;\n  }\n}\n";
/// A set of more variants than that is left as it is drawn: each is written in the sheet.
const MOST: usize = 24;

/// What a page does by itself: a link, or a window that opens or closes. A press and its end are a click there.
pub(super) fn is_plain(r: &Reaction) -> bool {
    let goes = |a: &Action| matches!(a.kind, Some(Do::Navigate | Do::Url | Do::Back | Do::Close | Do::Overlay | Do::Swap | Do::ScrollTo));
    matches!(r.trigger.on, Some(On::Click | On::Press | On::Down | On::Up)) && r.trigger.delay == 0.0 && matches!(&r.actions[..], [a] if goes(a))
}
/// Whether the script answers the clicks of a layer.
pub(super) fn is_clicked(d: &Doc, id: Id) -> bool {
    model::read(d, id).iter().find(|r| r.trigger.on == Some(On::Click)).is_some_and(|r| !is_plain(r) && !r.actions.is_empty())
}

/// An instance and what it can become: the variant of each copy of it, by the name the page gives it.
struct Turn {
    set: String,
    own: String,
    names: HashMap<Id, String>,
}
struct Cast<'a> {
    d: &'a Doc,
    screens: &'a [Id],
    windows: &'a [Window],
    route: &'a dyn Fn(Id) -> Option<String>,
    vars: Variables,
    /// How the script finds a layer.
    names: HashMap<Id, String>,
    taken: HashSet<String>,
    /// The layer of the page each layer of another variant is.
    home: HashMap<Id, Id>,
    turns: HashMap<Id, Turn>,
    held: Vec<Id>,
}

/// Has the layers of `screens` say what they do but `opens` and links do not.
pub(super) fn play(d: &mut Doc, screens: &[Id], windows: &[Window], route: &dyn Fn(Id) -> Option<String>, w: &mut Web) {
    let layers = |d: &Doc| screens.iter().flat_map(|s| d.walk(*s).collect::<Vec<_>>()).filter(|i| (d.is_layer(*i) || screens.contains(i)) && is_seen_in(d, *i)).collect::<Vec<_>>();
    let all = layers(d);
    let mut turns = HashMap::new();
    // For a layer, what it is in the other variants of the instance around it.
    let mut twins: HashMap<Id, Vec<(Id, String, Id)>> = HashMap::new();
    let mut home = HashMap::new();
    let mut only = vec![];
    for id in &all {
        if !is_instance(d, *id) {
            continue;
        }
        let Some((turn, drawn)) = turned(d, *id) else { continue };
        for (name, twin) in drawn {
            let (pairs, apart) = wear_as(d, *id, twin, (&turn.set, &turn.own, &name), w);
            for (a, b) in pairs {
                home.insert(b, a);
                twins.entry(a).or_default().push((*id, name.clone(), b))
            }
            only.extend(apart.into_iter().flat_map(|k| d.walk(k).collect::<Vec<_>>()))
        }
        let own = w.attrs.entry(*id).or_default();
        own.push(("data-turns".into(), turn.set.clone()));
        own.push(("data-variant".into(), turn.own.clone()));
        turns.insert(*id, turn);
    }
    let mut c = Cast { d, screens, windows, route, vars: Variables::of(d), names: HashMap::new(), taken: HashSet::new(), home, turns, held: vec![] };
    let mut any = !c.turns.is_empty();
    for id in all.into_iter().chain(only.into_iter().filter(|i| d.is_layer(*i))) {
        let mut said = c.reactions(id, false, w);
        let others: Vec<_> = twins.get(&id).into_iter().flatten().map(|(i, name, twin)| (*i, name.clone(), c.reactions(*twin, true, w))).collect();
        // What is the same in all is said once.
        if let Some((instance, ..)) = others.first().filter(|_| others.iter().any(|o| o.2 != said)) {
            let t = &c.turns[instance];
            let of = |list: Vec<Value>, variant: &str| list.into_iter().map(|mut r| { r["is"] = json!([t.set, variant]); r }).collect::<Vec<_>>();
            said = of(said, &t.own);
            said.extend(others.into_iter().flat_map(|o| of(o.2, &o.1)))
        }
        if said.is_empty() {
            continue;
        }
        any = true;
        if said.iter().any(|r| r["on"] == "click") {
            pressable(d, id, w)
        }
        w.attrs.entry(id).or_default().push(("data-does".into(), Value::Array(said).to_string()))
    }
    if !any {
        return;
    }
    for (id, n) in &c.names {
        w.attrs.entry(*id).or_default().push(("data-layer".into(), n.clone()))
    }
    if !c.held.is_empty() {
        w.more.push_str(HELD);
        for id in c.held {
            let own = w.attrs.entry(id).or_default();
            if own.iter().all(|a| a.0 != "data-held") {
                own.push(("data-held".into(), String::new()));
                if kalka_canvas::movie_of(d, id).is_some() {
                    own.push(("data-film".into(), String::new()))
                }
            }
        }
    }
    w.works = true;
    w.plays = true
}

/// The variants an instance may become, each drawn beside the page; `None` when it stays what it is.
fn turned(d: &mut Doc, id: Id) -> Option<(Turn, Vec<(String, Id)>)> {
    let main = component_of(d, id)?;
    let set = set_of(d, main)?;
    let body = d.pages()[d.page_of(id)?].body;
    // A change is of the nearest instance of that set around the layer that asks for it.
    let asks = |d: &Doc, at: Id| -> Vec<Id> {
        let is_of = |i: &Id| is_instance(d, *i) && component_of(d, *i).and_then(|c| set_of(d, c)) == Some(set);
        let mut out = vec![];
        for l in d.walk(at).filter(|l| d.is_layer(*l)) {
            for a in model::read(d, l).iter().flat_map(|r| every(&r.actions)).filter(|a| a.is(Do::ChangeTo)) {
                out.extend(d.by_kalka_id(&a.to).filter(|t| set_of(d, *t) == Some(set) && d.up(l).find(is_of) == Some(at)))
            }
        }
        out
    };
    let mut found = vec![(main, id)];
    let mut next = 0;
    while let Some((_, at)) = found.get(next).copied() {
        next += 1;
        for to in asks(d, at) {
            if found.len() >= MOST || found.iter().any(|f| f.0 == to) {
                continue;
            }
            d.begin("Draw a variant");
            let twin = d.copy(id);
            d.insert(twin, body, NONE);
            d.commit();
            if swap(d, twin, to) {
                found.push((to, twin))
            }
        }
    }
    if found.len() < 2 {
        return None;
    }
    let mut taken = HashSet::new();
    let mut names = HashMap::new();
    for (component, _) in &found {
        names.insert(*component, free(&d.layer_name(*component), "variant", &mut taken));
    }
    let own = names[&main].clone();
    let drawn = found[1..].iter().map(|(c, twin)| (names[c].clone(), *twin)).collect();
    let set = Some(slug(&d.layer_name(set))).filter(|s| !s.is_empty()).unwrap_or("set".into());
    Some((Turn { set, own, names }, drawn))
}
/// A name no other has: `title`, `title-2`.
fn free(name: &str, other: &str, taken: &mut HashSet<String>) -> String {
    let base = Some(slug(name)).filter(|s| !s.is_empty()).unwrap_or(other.into());
    (1..).map(|n| if n == 1 { base.clone() } else { format!("{base}-{n}") }).find(|n| taken.insert(n.clone())).unwrap_or(base)
}

impl Cast<'_> {
    /// `drawn` for a layer of another variant, whose links and windows nothing else says.
    fn reactions(&mut self, id: Id, drawn: bool, w: &mut Web) -> Vec<Value> {
        let all = model::read(self.d, id);
        // A click does the first thing it is for.
        let first = all.iter().position(|r| r.trigger.on == Some(On::Click));
        let own = |n: usize, r: &Reaction| (drawn || !is_plain(r)) && (r.trigger.on != Some(On::Click) || first == Some(n));
        all.iter().enumerate().filter(|(n, r)| own(*n, r)).filter_map(|(_, r)| self.reaction(id, r, w)).collect()
    }
    fn reaction(&mut self, id: Id, r: &Reaction, w: &mut Web) -> Option<Value> {
        let t = &r.trigger;
        let on = match t.on? {
            On::Click => "click",
            On::Double => "double",
            On::Long => "long",
            On::Drag => "drag",
            On::Swipe => "swipe",
            On::Hover => "hover",
            On::Press => "press",
            On::Key => "key",
            On::Enter => "enter",
            On::Leave => "leave",
            On::Down => "down",
            On::Up => "up",
            On::Follow => "follow",
            On::Opens => "opens",
            On::InView => "in",
            On::OutView => "out",
            On::Scroll => "scroll",
            On::Changed => "changed",
            On::Delay => "delay",
            On::MediaHit => "hit",
            On::MediaEnd => "end",
        };
        let mut m = Map::new();
        m.insert("on".into(), on.into());
        if t.delay > 0.0 {
            m.insert("after".into(), ms(t.delay));
        }
        match t.on? {
            On::Key if t.keys.is_empty() => return None,
            On::Key => m.insert("keys".into(), json!(t.keys)),
            On::Swipe => m.insert("way".into(), t.way.word().to_lowercase().into()),
            On::MediaHit => m.insert("at".into(), short(t.at)),
            On::Changed => m.insert("var".into(), self.vars.get(&t.variable)?.prop.clone().into()),
            // The page itself: how far it is scrolled, not where it is.
            On::Scroll if self.screens.contains(&id) => m.insert("whole".into(), true.into()),
            // The layer stays under the pointer until it is let go.
            On::Drag if r.actions.first().and_then(|a| a.transition).is_some_and(|t| t.kind == Move::Smart) => m.insert("pulls".into(), true.into()),
            _ => None,
        };
        let all = self.actions(id, &r.actions, w);
        m.insert("do".into(), Some(all).filter(|a| !a.is_empty())?.into());
        Some(m.into())
    }
    fn actions(&mut self, id: Id, all: &[Action], w: &mut Web) -> Vec<Value> {
        all.iter().filter_map(|a| self.action(id, a, w)).collect()
    }
    fn action(&mut self, id: Id, a: &Action, w: &mut Web) -> Option<Value> {
        let d = self.d;
        Some(match a.kind? {
            Do::Animate => {
                let on = aim(d, id, &a.to).unwrap_or(id);
                let is_cascade = motion::read(d, on).is_some_and(|m| m.preset == Preset::Cascade);
                let all: Vec<Id> = if is_cascade { d.layers(on).collect() } else { vec![on] };
                let to = self.named(id, &all)?;
                let held: Vec<Id> = all.iter().map(|i| self.at_home(*i)).collect();
                self.held.extend(held);
                with_target(json!({"do": "animate", "play": word(a.play)}), to)
            }
            Do::Style => {
                let on = aim(d, id, &a.to).unwrap_or(id);
                let look: BTreeMap<&str, &str> = a.look.iter().filter(|l| is_property(&l.0) && is_value(&l.1) && !l.1.contains("url(")).map(|l| (&*l.0, &*l.1)).collect();
                if look.is_empty() {
                    return None;
                }
                let to = self.named(id, &[on])?;
                timed(with_target(json!({"do": "style", "play": word(a.play), "look": look}), to), a.transition)
            }
            Do::Follow => {
                let on = aim(d, id, &a.to).unwrap_or(id);
                let to = self.named(id, &[on])?;
                with_target(json!({"do": "follow", "by": short(a.by)}), to)
            }
            Do::Wait => json!({"do": "wait", "time": ms(a.time)}),
            Do::Navigate => json!({"do": "go", "url": (self.route)(d.artboard_of(d.by_kalka_id(&a.to)?)?)?}),
            Do::Url => {
                let start = a.url.trim().to_ascii_lowercase();
                (start.starts_with("https://") || start.starts_with("http://")).then(|| json!({"do": "go", "url": a.url.trim(), "new": a.new_tab}))?
            }
            Do::Back => json!({"do": "back"}),
            Do::Close => json!({"do": "close"}),
            Do::Overlay | Do::Swap => {
                let to = d.by_kalka_id(&a.to)?;
                let x = self.windows.iter().find(|x| x.id == to)?;
                json!({"do": "open", "window": format!("window-{}", x.name), "swaps": a.is(Do::Swap), "offset": a.offset.map(|o| [short(o.0), short(o.1)])})
            }
            Do::ScrollTo => {
                let to = aim(d, id, &a.to)?;
                let to = self.named(id, &[to])?;
                with_target(json!({"do": "scroll", "smooth": a.transition.is_some()}), to)
            }
            Do::ChangeTo => {
                let to = d.by_kalka_id(&a.to)?;
                let set = set_of(d, to)?;
                let i = d.up(id).find(|i| is_instance(d, *i) && component_of(d, *i).and_then(|c| set_of(d, c)) == Some(set))?;
                let t = self.turns.get(&self.at_home(i))?;
                timed(json!({"do": "change", "set": t.set, "variant": t.names.get(&to)?}), a.transition)
            }
            Do::SetVariable => {
                let (c, v) = self.vars.find(&a.to)?;
                let c = &self.vars.collections[c];
                json!({"do": "set", "var": self.variable(&a.to)?, "modes": c.switch(), "to": self.worth(a.value.as_ref()?)?, "unit": unit(c.value(&c.variables[v], c.default_mode))})
            }
            Do::SetMode => {
                let c = self.vars.collections.iter().find(|c| c.id == a.to)?;
                let m = c.modes.iter().position(|m| m.id == a.mode)?;
                let (switch, word) = (c.switch(), c.words().swap_remove(m));
                // No layer is in it yet, and its rules are to be kept.
                w.modes.push((Name::of(&switch).text(), word.clone()));
                json!({"do": "mode", "name": switch, "mode": word})
            }
            Do::If => {
                let blocks: Vec<Value> = a.blocks.iter().map(|b| {
                    // A condition that cannot be read does not hold.
                    let when = b.condition.as_ref().map(|c| self.worth(c).unwrap_or(json!({"is": false})));
                    json!({"if": when, "do": self.actions(id, &b.actions, w)})
                }).collect();
                json!({"do": "if", "blocks": blocks})
            }
            Do::Media => {
                let on = aim(d, id, &a.to).unwrap_or(id);
                let to = self.named(id, &[on])?;
                with_target(json!({"do": "media", "what": a.media.to_lowercase(), "by": short(if a.media == "SKIP_TO" { a.time } else { a.skip })}), to)
            }
        })
    }
    fn at_home(&self, id: Id) -> Id {
        self.home.get(&id).copied().unwrap_or(id)
    }
    /// How a layer names others: not at all when it is about itself. `None` when they are not on the page.
    fn named(&mut self, from: Id, all: &[Id]) -> Option<Vec<String>> {
        let d = self.d;
        let ids: Vec<Id> = all.iter().map(|i| self.at_home(*i)).collect();
        if ids == [self.at_home(from)] {
            return Some(vec![]);
        }
        // What only another variant holds is on no screen, and is written all the same.
        let is_there = |i: &Id| d.artboard_of(*i).is_some_and(|a| self.screens.contains(&a)) || d.artboard_of(*i) == d.artboard_of(from);
        if ids.is_empty() || !ids.iter().all(is_there) {
            return None;
        }
        Some(ids.into_iter().map(|i| {
            let taken = &mut self.taken;
            self.names.entry(i).or_insert_with(|| free(&d.layer_name(i), "layer", taken)).clone()
        }).collect())
    }
    /// A variable: what the sheet calls it, and what it is worth when it says nothing, which it does not of one that
    /// only conditions read.
    fn variable(&self, id: &str) -> Option<Value> {
        let (c, i) = self.vars.find(id)?;
        let c = &self.vars.collections[c];
        let v = &c.variables[i];
        let kind = match v.kind {
            VariableKind::Number => "number",
            VariableKind::Flag => "flag",
            VariableKind::Color => "color",
            VariableKind::Text => "text",
        };
        Some(json!({"name": v.prop, "kind": kind, "was": resolve(c.value(v, c.default_mode), &self.vars.shown()).trim()}))
    }
    /// An expression, as short as it can be said.
    fn worth(&self, e: &Value) -> Option<Value> {
        let word = |k: &str| e[k].as_str().unwrap_or("");
        Some(match word("type") {
            "VALUE" => json!({"is": match &e["value"] {
                v @ (Value::Number(_) | Value::Bool(_) | Value::String(_)) => v.clone(),
                c => expr::color(c)?.css().into(),
            }, "kind": if e["value"].is_object() { Some("color") } else { None }}),
            "VARIABLE" => json!({"var": self.variable(word("variableId"))?}),
            "EXPRESSION" => json!({"sign": word("operator").to_lowercase(), "of": e["operands"].as_array()?.iter().map(|x| self.worth(x).unwrap_or(Value::Null)).collect::<Vec<_>>()}),
            _ => return None,
        })
    }
}

fn with_target(mut a: Value, to: Vec<String>) -> Value {
    if !to.is_empty() {
        a["to"] = json!(to)
    }
    a
}
fn timed(mut a: Value, t: Option<Transition>) -> Value {
    if let Some(t) = t {
        let run = Run::new(t.ease, t.seconds);
        a["takes"] = json!([ms(run.seconds), run.css()])
    }
    a
}
fn word(p: Play) -> &'static str {
    match p {
        Play::Forward => "on",
        Play::Backward => "back",
        Play::Toggle => "turn",
        Play::Loop => "loop",
    }
}
/// Without the digits a number of 32 bits gets when it is written in 64.
fn short(n: f32) -> Value {
    json!((f64::from(n) * 1000.0).round() / 1000.0)
}
fn ms(seconds: f32) -> Value {
    json!((f64::from(seconds) * 1000.0).round() as u64)
}
fn unit(css: &str) -> &str {
    kalka_parts::variables::number_of(css).map_or("", |n| n.1)
}
