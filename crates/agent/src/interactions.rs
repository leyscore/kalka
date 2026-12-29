// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What layers do when someone uses them, for agents: one line for each interaction, `click: go 2:4 slide-in left
//! 300ms`, read and written in the same words.
use crate::desk::{Args, Desk, find_layer};
use kalka_doc::{Doc, Id, name};
use kalka_parts::variables::{VariableKind, Variables};
use kalka_proto::ease::Kind;
use kalka_proto::line::Row;
use kalka_proto::links::{self, aim};
use kalka_proto::model::{self, Block, Transition, Trigger, every};
use kalka_proto::player::is_property;
use kalka_proto::{Action, Do, Ease, Move, On, Play, Reaction, Way, formula, motion};
use kalka_style::value::{self, show};
use serde_json::Value;

const ONS: [(&str, On); 21] = [
    ("click", On::Click),
    ("double-click", On::Double),
    ("hover", On::Hover),
    ("press", On::Press),
    ("long-press", On::Long),
    ("drag", On::Drag),
    ("swipe", On::Swipe),
    ("mouse", On::Follow),
    ("enter", On::Enter),
    ("leave", On::Leave),
    ("down", On::Down),
    ("up", On::Up),
    ("open", On::Opens),
    ("in-view", On::InView),
    ("out-of-view", On::OutView),
    ("scroll", On::Scroll),
    ("after", On::Delay),
    ("key", On::Key),
    ("changed", On::Changed),
    ("video-at", On::MediaHit),
    ("video-end", On::MediaEnd),
];
const MOVES: [(&str, Move); 7] = [("dissolve", Move::Dissolve), ("smart", Move::Smart), ("move-in", Move::MoveIn), ("move-out", Move::MoveOut), ("push", Move::Push), ("slide-in", Move::SlideIn), ("slide-out", Move::SlideOut)];
const WAYS: [(&str, Way); 4] = [("left", Way::Left), ("right", Way::Right), ("up", Way::Top), ("down", Way::Bottom)];
const EASES: [(&str, Kind); 11] = [
    ("in", Kind::In),
    ("out", Kind::Out),
    ("both", Kind::InOut),
    ("even", Kind::Linear),
    ("in-back", Kind::InBack),
    ("out-back", Kind::OutBack),
    ("both-back", Kind::InOutBack),
    ("gentle", Kind::Gentle),
    ("quick", Kind::Quick),
    ("bouncy", Kind::Bouncy),
    ("slow", Kind::Slow),
];
const PLAYS: [(&str, Play); 4] = [("once", Play::Forward), ("back", Play::Backward), ("turn", Play::Toggle), ("loop", Play::Loop)];
const VIDEOS: [(&str, &str); 9] = [("play", "PLAY"), ("pause", "PAUSE"), ("toggle", "TOGGLE_PLAY_PAUSE"), ("mute", "MUTE"), ("unmute", "UNMUTE"), ("toggle-sound", "TOGGLE_MUTE_UNMUTE"), ("forward", "SKIP_FORWARD"), ("backward", "SKIP_BACKWARD"), ("at", "SKIP_TO")];
/// As browsers number them; letters and digits are their own.
const KEYS: [(&str, u32); 18] = [("Backspace", 8), ("Tab", 9), ("Enter", 13), ("Shift", 16), ("Ctrl", 17), ("Alt", 18), ("Escape", 27), ("Space", 32), ("PageUp", 33), ("PageDown", 34), ("End", 35), ("Home", 36), ("Left", 37), ("Up", 38), ("Right", 39), ("Down", 40), ("Delete", 46), ("Cmd", 91)];
/// Conditionals inside conditionals, at most.
const DEEP: usize = 6;
/// Where the variables an agent makes for them go.
const STATE: &str = "Prototype";

fn of<T: Copy>(all: &[(&str, T)], w: &str) -> Option<T> {
    all.iter().find(|x| x.0 == w).map(|x| x.1)
}
fn word<'a, T: PartialEq>(all: &[(&'a str, T)], v: &T) -> &'a str {
    all.iter().find(|x| x.1 == *v).map_or("?", |x| x.0)
}
fn names<T>(all: &[(&str, T)]) -> String {
    all.iter().map(|x| x.0).collect::<Vec<_>>().join(", ")
}

/// `set_interactions`: all or nothing.
pub fn set(desk: &mut dyn Desk, a: &Args) -> Result<String, String> {
    let said = a.0.get("interactions").and_then(Value::as_object).filter(|m| !m.is_empty()).ok_or("interactions is missing: { \"layer id\": [\"click: go 2:4\"] }.")?;
    let d = desk.doc_mut();
    let mut vars = Variables::of(d);
    let new = state(d, &mut vars, a)?;
    let d = desk.doc();
    let mut all = vec![];
    for (id, lines) in said {
        let own = find_layer(d, id)?;
        let lines: Vec<&str> = match lines {
            Value::String(s) => vec![s],
            Value::Array(l) => l.iter().map(|v| v.as_str().unwrap_or("")).collect(),
            Value::Null => vec![],
            _ => return Err(format!("What {id} does is a list of lines, as in [\"click: go 2:4\"].")),
        };
        let mut r = Reader { d, vars: &vars, own, met: vec![], deep: 0 };
        let list = lines.iter().map(|l| r.line(l).map_err(|e| format!("{id}, {l:?}: {e}"))).collect::<Result<Vec<_>, _>>()?;
        all.push((own, list, r.met))
    }
    let d = desk.doc_mut();
    if new && !vars.save(d, "Variables") {
        return Err("The variables of this document cannot be read, so none can be added.".into());
    }
    for (own, list, met) in &mut all {
        // A layer is only named by its own id: one that had none gets one.
        for i in met.iter() {
            let (was, new) = (crate::id_of(d, *i), links::id_of(d, *i));
            if was != new {
                list.iter_mut().for_each(|r| rename(&mut r.actions, &was, &new))
            }
        }
        model::write(d, *own, list);
        // Someone who presents starts at a screen that leads somewhere.
        if let (Some(screen), Some(page)) = (d.artboard_of(*own), d.page_of(*own))
            && list.iter().flat_map(|r| every(&r.actions)).any(|a| a.is(Do::Navigate))
            && links::flows(d, page).is_empty()
        {
            links::add_flow(d, page, screen)
        }
    }
    let d = desk.doc();
    Ok(all.iter().map(|x| told(d, x.0)).collect::<Vec<_>>().join("\n"))
}
/// The variables these interactions work with, those that are not there yet. Whether there were some.
fn state(d: &mut Doc, vars: &mut Variables, a: &Args) -> Result<bool, String> {
    let Some(said) = a.0.get("state").and_then(Value::as_object) else { return Ok(false) };
    let mut any = false;
    for (n, v) in said {
        if vars.all().any(|(_, x)| x.name == *n) {
            continue;
        }
        let (kind, worth) = match v {
            Value::Bool(b) => (VariableKind::Flag, b.to_string()),
            Value::Number(n) => (VariableKind::Number, n.to_string()),
            Value::String(s) => (VariableKind::Text, s.clone()),
            _ => return Err(format!("{n} starts at a number, a text, true or false.")),
        };
        let c = vars.collections.iter().position(|c| c.name == STATE).unwrap_or_else(|| vars.add_collection(d, STATE));
        vars.add(d, c, n, kind, &worth);
        any = true
    }
    Ok(any)
}
fn rename(all: &mut [Action], was: &str, new: &str) {
    for a in all {
        if a.to == was {
            a.to = new.into()
        }
        a.blocks.iter_mut().for_each(|b| rename(&mut b.actions, was, new))
    }
}
/// `get_interactions`.
pub fn read(desk: &dyn Desk, a: &Args) -> Result<String, String> {
    let d = desk.doc();
    let top = if a.has("id") { a.layer(d, "id")? } else { d.pages()[desk.page()].body };
    let all: Vec<String> = d.walk(top).filter(|i| d.is_layer(*i) && !model::read(d, *i).is_empty()).map(|i| told(d, i)).collect();
    Ok(if all.is_empty() { "No layer does anything here.".into() } else { all.join("\n") })
}

struct Reader<'a> {
    d: &'a Doc,
    vars: &'a Variables,
    own: Id,
    /// The layers that are named.
    met: Vec<Id>,
    deep: usize,
}
/// Cuts at a sign that is in no quotes, brackets nor braces.
fn cut(said: &str, sign: char) -> Vec<&str> {
    let (mut out, mut from, mut deep, mut quote) = (vec![], 0, 0i32, None);
    for (i, c) in said.char_indices() {
        match (quote, c) {
            (Some(q), _) => quote = (q != c).then_some(q),
            (None, '"' | '\'') => quote = Some(c),
            (None, '{' | '(') => deep += 1,
            (None, '}' | ')') => deep -= 1,
            _ if c == sign && deep == 0 => {
                out.push(said[from..i].trim());
                from = i + c.len_utf8()
            }
            _ => {}
        }
    }
    out.push(said[from..].trim());
    out
}
/// What is before braces, in them, and after.
fn braces(said: &str) -> Option<(&str, &str, &str)> {
    let from = said.find('{')?;
    let (mut deep, mut quote) = (0, None);
    for (i, c) in said[from..].char_indices() {
        match (quote, c) {
            (Some(q), _) => quote = (q != c).then_some(q),
            (None, '"' | '\'') => quote = Some(c),
            (None, '{') => deep += 1,
            (None, '}') => {
                deep -= 1;
                if deep == 0 {
                    return Some((said[..from].trim(), &said[from + 1..from + i], said[from + i + 1..].trim()));
                }
            }
            _ => {}
        }
    }
    None
}
fn seconds(w: &str) -> Option<f32> {
    let (n, unit) = value::number(w)?;
    let s = match unit {
        "ms" => n / 1000.0,
        "s" => n,
        _ => return None,
    };
    (0.0..=600.0).contains(&s).then_some(s)
}
fn ease(w: &str) -> Option<Ease> {
    let four = |v: &str| -> Option<[f32; 4]> {
        let all: Vec<f32> = value::list(v).map(|n| value::number(n).filter(|n| n.1.is_empty()).map(|n| n.0)).collect::<Option<_>>()?;
        let mut out = [0.0; 4];
        (all.len() == 4 || all.len() == 3).then(|| out[..all.len()].copy_from_slice(&all))?;
        Some(out)
    };
    match value::call(w) {
        Some(("cubic-bezier", v)) => Some(Ease { kind: Kind::Curve, by_hand: four(v)? }),
        // Nothing weighs nothing, and what is never held back never stops.
        Some(("spring", v)) => Some(Ease { kind: Kind::Spring, by_hand: four(v).filter(|v| v[0] > 0.0 && v[1] > 0.0 && v[2] > 0.0)? }),
        _ => of(&EASES, w).map(Ease::of),
    }
}

impl Reader<'_> {
    fn line(&mut self, said: &str) -> Result<Reaction, String> {
        let (when, does) = said.split_once(':').ok_or("Say when, then what it does: \"click: go 2:4\".")?;
        let mut w = when.split_whitespace();
        let first = w.next().unwrap_or("");
        let on = of(&ONS, first).ok_or_else(|| format!("There is no {first:?}. When is one of: {}.", names(&ONS)))?;
        let rest: Vec<&str> = w.collect();
        let mut t = Trigger::default();
        (t.on, t.delay) = (Some(on), if on == On::Long { 0.5 } else { 0.0 });
        match (on, &rest[..]) {
            (On::Swipe, [w]) => t.way = of(&WAYS, w).ok_or("swipe left, right, up or down.")?,
            (On::Swipe, _) => return Err("swipe left, right, up or down.".into()),
            (On::Key, [k]) => t.keys = k.split('+').map(key).collect::<Option<_>>().ok_or_else(|| format!("{k} is no key. A letter, a digit, or: {}; Ctrl+K for two.", names(&KEYS)))?,
            (On::Key, _) => return Err("Which key: key Enter, key Ctrl+K.".into()),
            (On::Changed, [_, ..]) => t.variable = self.variable(&rest.join(" "))?,
            (On::MediaHit, [s]) => t.at = seconds(s).ok_or("video-at 3s.")?,
            (On::Changed, _) => return Err("Which variable: changed count.".into()),
            (On::MediaHit | On::Delay, []) => return Err(format!("{first} wants a time: {first} 800ms.")),
            (On::Long | On::Delay | On::Enter | On::Leave | On::Down | On::Up, [s]) => t.delay = seconds(s).ok_or_else(|| format!("{first} takes a time: {first} 800ms."))?,
            (_, []) => {}
            _ => return Err(format!("{first} takes nothing after it.")),
        }
        let actions = self.actions(does)?;
        if actions.is_empty() {
            return Err("It does nothing.".into());
        }
        if on.is_followed() && !every(&actions).iter().any(|a| a.is(Do::Animate) || on == On::Follow && a.is(Do::Follow)) {
            return Err(format!("{first} leads something along: play, for how far an animation is{}.", if on == On::Follow { ", or follow, to go with the mouse" } else { "" }));
        }
        let mut r = Reaction::new(on, actions);
        r.trigger = t;
        Ok(r)
    }
    fn actions(&mut self, said: &str) -> Result<Vec<Action>, String> {
        cut(said, ';').into_iter().filter(|a| !a.is_empty()).map(|a| self.action(a)).collect()
    }
    fn variable(&self, name: &str) -> Result<String, String> {
        self.vars.all().find(|(_, v)| v.name == name || v.prop == name || v.id == name).map(|v| v.1.id.clone()).ok_or_else(|| format!("There is no variable {name:?}: give it with what it starts at, state: {{\"{name}\": 0}}."))
    }
    fn layer(&mut self, w: &str) -> Result<Id, String> {
        let id = find_layer(self.d, w)?;
        self.met.push(id);
        Ok(id)
    }
    /// The layer an action is about when it names one first: itself, without.
    fn about(&mut self, words: &mut Vec<&str>) -> Result<String, String> {
        let Some(w) = words.first().filter(|w| crate::layer_named(self.d, w).is_some()) else { return Ok(String::new()) };
        let id = self.layer(w)?;
        words.remove(0);
        Ok(if id == self.own { String::new() } else { crate::id_of(self.d, id) })
    }
    /// How it goes there, whichever way round it is said. What is left are words it does not know.
    fn moves(&self, words: &mut Vec<&str>, kind: Option<Move>) -> Option<Transition> {
        let mut t = Transition { kind: kind.unwrap_or(Move::Dissolve), ..Transition::default() };
        let mut any = false;
        words.retain(|w| {
            let known = if let Some(m) = of(&MOVES, w) {
                t.kind = m;
                true
            } else if let Some(way) = of(&WAYS, w) {
                t.way = way;
                true
            } else if let Some(s) = seconds(w) {
                t.seconds = s;
                true
            } else if let Some(e) = ease(w) {
                t.ease = e;
                true
            } else if *w == "matching" {
                t.matching = true;
                true
            } else {
                false
            };
            any |= known;
            !known
        });
        any.then_some(t)
    }
    fn action(&mut self, said: &str) -> Result<Action, String> {
        let (what, rest) = said.split_once(char::is_whitespace).unwrap_or((said, ""));
        let rest = rest.trim();
        let mut w: Vec<&str> = value::words(rest).collect();
        let mut a;
        match what {
            "go" | "overlay" | "swap" => {
                a = Action::new(match what {
                    "go" => Do::Navigate,
                    "swap" => Do::Swap,
                    _ => Do::Overlay,
                });
                let to = self.layer(w.first().ok_or_else(|| format!("{what} where? {what} 2:4."))?)?;
                w.remove(0);
                let page = self.d.page_of(self.own).unwrap_or(0);
                if !links::screens(self.d, page).contains(&to) {
                    return Err(format!("{} is not a screen of this page: {what} leads to one. scroll goes to a layer.", self.d.layer_name(to)));
                }
                if a.is(Do::Navigate) && self.d.artboard_of(self.own) == Some(to) {
                    return Err("It is in that screen already.".into());
                }
                a.to = crate::id_of(self.d, to);
                a.transition = self.moves(&mut w, None);
                if a.is(Do::Navigate) {
                    a.keep_scroll = takes(&mut w, "keep-scroll")
                }
            }
            "back" => a = Action::new(Do::Back),
            "close" => a = Action::new(Do::Close),
            "scroll" => {
                a = Action::new(Do::ScrollTo);
                let to = self.layer(w.first().ok_or("scroll where? scroll 2:4.")?)?;
                if self.d.artboard_of(to) != self.d.artboard_of(self.own) {
                    return Err(format!("{} is in another screen: go there.", self.d.layer_name(to)));
                }
                w.remove(0);
                a.to = crate::id_of(self.d, to);
                a.transition = self.moves(&mut w, None)
            }
            "url" => {
                let to = w.first().filter(|u| u.starts_with("https://") || u.starts_with("http://")).ok_or("url wants an address: url https://example.com.")?;
                a = Action::address(to);
                w.remove(0);
                a.new_tab = !takes(&mut w, "here")
            }
            "change" => {
                a = Action::new(Do::ChangeTo);
                let to = self.layer(w.first().ok_or("change to which variant? change 2:4.")?)?;
                w.remove(0);
                if !links::targets(self.d, 0, self.own, Do::ChangeTo).contains(&to) {
                    return Err(format!("{} is not a variant of the component this layer is in.", self.d.layer_name(to)));
                }
                a.to = crate::id_of(self.d, to);
                a.transition = self.moves(&mut w, Some(Move::Smart))
            }
            "play" => {
                a = Action::new(Do::Animate);
                a.to = self.about(&mut w)?;
                if let Some(p) = w.first().and_then(|x| of(&PLAYS, x)) {
                    a.play = p;
                    w.remove(0);
                }
                let on = aim(self.d, self.own, &a.to).unwrap_or(self.own);
                let film = [name::KALKA_LOTTIE, name::KALKA_SOLID].iter().any(|n| !self.d.attr(on, *n).is_empty());
                if a.play == Play::Loop && !film {
                    return Err("loop is for a Lottie or a 3D object. An animation says itself that it goes on: animate_layers, repeat loop.".into());
                }
                if !film && Row::read(self.d, on, None).span.is_none() && motion::read(self.d, on).is_none() {
                    return Err(format!("{} does not move yet: write its animation first, as CSS or with animate_layers.", self.d.layer_name(on)));
                }
            }
            "style" => {
                a = Action::new(Do::Style);
                let (before, look, after) = braces(rest).ok_or("style wants its CSS in braces: style 2:4 { opacity: 0.5 } 200ms.")?;
                w = value::words(before).collect();
                a.to = self.about(&mut w)?;
                for l in cut(look, ';').into_iter().filter(|l| !l.is_empty()) {
                    let (n, v) = l.split_once(':').map(|(n, v)| (n.trim(), v.trim())).filter(|(n, v)| is_property(n) && !v.is_empty()).ok_or_else(|| format!("{l:?} is no declaration: opacity: 0.5."))?;
                    a.look.push((n.into(), v.into()))
                }
                if a.look.is_empty() {
                    return Err("It sets nothing.".into());
                }
                w.extend(value::words(after));
                if takes(&mut w, "turn") {
                    a.play = Play::Toggle
                }
                a.transition = self.moves(&mut w, Some(Move::Smart))
            }
            "follow" => {
                a = Action::new(Do::Follow);
                a.to = self.about(&mut w)?;
                if let Some(n) = w.first().and_then(|n| value::share(n)) {
                    a.by = n.clamp(-5.0, 5.0);
                    w.remove(0);
                }
            }
            "wait" => {
                a = Action::new(Do::Wait);
                a.time = w.first().and_then(|s| seconds(s)).ok_or("wait 300ms.")?;
                w.remove(0);
            }
            "set" => {
                let (name, worth) = rest.split_once('=').ok_or("set count = count + 1.")?;
                a = Action::to(Do::SetVariable, &self.variable(name.trim())?);
                a.value = Some(self.formula(worth)?);
                w.clear()
            }
            "mode" => {
                let (c, m) = rest.split_once('=').ok_or("mode Theme = Dark.")?;
                let c = self.vars.collections.iter().find(|x| x.name == c.trim()).ok_or_else(|| format!("There are no variables called {:?}. They are: {}.", c.trim(), self.vars.collections.iter().map(|x| x.name.as_str()).collect::<Vec<_>>().join(", ")))?;
                let m = c.modes.iter().find(|x| x.name == m.trim()).ok_or_else(|| format!("{} has no such mode. They are: {}.", c.name, c.modes.iter().map(|x| x.name.as_str()).collect::<Vec<_>>().join(", ")))?;
                a = Action::to(Do::SetMode, &c.id);
                a.mode = m.id.clone();
                w.clear()
            }
            "if" => {
                a = Action::when(vec![]);
                self.deep += 1;
                if self.deep > DEEP {
                    return Err("Too many conditions one in the other.".into());
                }
                let mut left = rest;
                loop {
                    let (when, inside, after) = braces(left).ok_or("if count > 2 { go 2:4 } else { back }.")?;
                    let condition = if when.is_empty() && !a.blocks.is_empty() { None } else { Some(self.formula(when)?) };
                    let last = condition.is_none();
                    a.blocks.push(Block { condition, actions: self.actions(inside)? });
                    let Some(more) = after.strip_prefix("else").filter(|_| !last) else {
                        w = value::words(after).collect();
                        break;
                    };
                    left = more.trim();
                    left = left.strip_prefix("if ").unwrap_or(left)
                }
                self.deep -= 1
            }
            "video" => {
                a = Action::new(Do::Media);
                a.to = self.about(&mut w)?;
                let does = w.first().and_then(|x| of(&VIDEOS, x)).ok_or_else(|| format!("video does one of: {}.", names(&VIDEOS)))?;
                a.media = does.into();
                w.remove(0);
                if does.starts_with("SKIP_") {
                    let s = w.first().and_then(|s| seconds(s)).ok_or("How far? video forward 5s, video at 12s.")?;
                    if does == "SKIP_TO" { a.time = s } else { a.skip = s }
                    w.remove(0);
                }
            }
            _ => return Err(format!("{what:?} is nothing it can do. It can: go, back, overlay, swap, close, scroll, url, change, play, style, follow, wait, set, mode, if, video.")),
        }
        if w.is_empty() { Ok(a) } else { Err(format!("{what} does not know {:?}.", w.join(" "))) }
    }
    fn formula(&self, said: &str) -> Result<Value, String> {
        formula::read(self.vars, said).map_err(|_| format!("{:?} cannot be worked out: numbers, \"text\", true, and variables by their name, with + - * / and < > = and or not.", said.trim()))
    }
}
fn takes(words: &mut Vec<&str>, one: &str) -> bool {
    let was = words.len();
    words.retain(|w| *w != one);
    words.len() < was
}
fn key(k: &str) -> Option<u32> {
    let mut letters = k.chars();
    match (letters.next()?, letters.next()) {
        (c, None) if c.is_ascii_alphanumeric() => Some(c.to_ascii_uppercase() as u32),
        _ => KEYS.iter().find(|x| x.0.eq_ignore_ascii_case(k)).map(|x| x.1),
    }
}
fn key_told(k: u32) -> String {
    match char::from_u32(k).filter(char::is_ascii_alphanumeric) {
        Some(c) => c.into(),
        None => KEYS.iter().find(|x| x.1 == k).map_or_else(|| format!("#{k}"), |x| x.0.into()),
    }
}

// ---- told

/// The layer, then a line for each thing it does.
fn told(d: &Doc, id: Id) -> String {
    let vars = Variables::of(d);
    let all = model::read(d, id);
    let mut out = format!("{} ({}):", d.layer_name(id), crate::id_of(d, id));
    if all.is_empty() {
        out += " nothing"
    }
    for r in &all {
        out += &format!("\n  {}: {}", when(&vars, &r.trigger), does(&vars, &r.actions))
    }
    out
}
fn time(s: f32) -> String {
    format!("{}ms", show(s * 1000.0, 0))
}
fn named(vars: &Variables, id: &str) -> String {
    vars.get(id).map_or_else(|| "?".into(), |v| v.name.clone())
}
fn when(vars: &Variables, t: &Trigger) -> String {
    let Some(on) = t.on else { return "?".into() };
    let w = word(&ONS, &on);
    match on {
        On::Swipe => format!("{w} {}", word(&WAYS, &t.way)),
        On::Key => format!("{w} {}", t.keys.iter().map(|k| key_told(*k)).collect::<Vec<_>>().join("+")),
        On::Changed => format!("{w} {}", named(vars, &t.variable)),
        On::MediaHit => format!("{w} {}", time(t.at)),
        On::Delay => format!("{w} {}", time(t.delay)),
        _ if t.delay > 0.0 && !(on == On::Long && t.delay == 0.5) => format!("{w} {}", time(t.delay)),
        _ => w.into(),
    }
}
fn does(vars: &Variables, all: &[Action]) -> String {
    all.iter().map(|a| action_told(vars, a)).collect::<Vec<_>>().join("; ")
}
fn moves_told(t: Option<Transition>, kind: Option<Move>) -> String {
    let Some(t) = t else { return String::new() };
    let mut out = String::new();
    if kind != Some(t.kind) {
        out += &format!(" {}", word(&MOVES, &t.kind));
        if t.kind.has_way() {
            out += &format!(" {}", word(&WAYS, &t.way))
        }
    }
    let e = match t.ease.kind {
        Kind::Curve => format!("cubic-bezier({})", t.ease.by_hand.map(|n| show(n, 2)).join(",")),
        Kind::Spring => format!("spring({})", t.ease.by_hand.map(|n| show(n, 2)).join(",")),
        k => word(&EASES, &k).into(),
    };
    out + &format!(" {} {e}{}", time(t.seconds), if t.matching { " matching" } else { "" })
}
fn action_told(vars: &Variables, a: &Action) -> String {
    let Some(kind) = a.kind else { return "?".into() };
    let worth = |v: &Option<Value>| v.as_ref().and_then(|v| formula::show(vars, v)).unwrap_or_else(|| "?".into());
    let to = if a.to.is_empty() { String::new() } else { format!(" {}", a.to) };
    let or_none = if to.is_empty() { " ?" } else { &to };
    match kind {
        Do::Navigate => format!("go{or_none}{}{}", moves_told(a.transition, None), if a.keep_scroll { " keep-scroll" } else { "" }),
        Do::Overlay => format!("overlay{or_none}{}", moves_told(a.transition, None)),
        Do::Swap => format!("swap{or_none}{}", moves_told(a.transition, None)),
        Do::Back => "back".into(),
        Do::Close => "close".into(),
        Do::ScrollTo => format!("scroll{or_none}{}", moves_told(a.transition, Some(Move::Dissolve))),
        Do::Url => format!("url {}{}", a.url, if a.new_tab { "" } else { " here" }),
        Do::ChangeTo => format!("change{or_none}{}", moves_told(a.transition, Some(Move::Smart))),
        Do::Animate => format!("play{to}{}", if a.play == Play::Forward { String::new() } else { format!(" {}", word(&PLAYS, &a.play)) }),
        Do::Style => format!("style{to} {{ {} }}{}{}", a.look.iter().map(|(n, v)| format!("{n}: {v}")).collect::<Vec<_>>().join("; "), moves_told(a.transition, Some(Move::Smart)), if a.play == Play::Toggle { " turn" } else { "" }),
        Do::Follow => format!("follow{to} {}%", show(a.by * 100.0, 0)),
        Do::Wait => format!("wait {}", time(a.time)),
        Do::SetVariable => format!("set {} = {}", named(vars, &a.to), worth(&a.value)),
        Do::SetMode => {
            let c = vars.collections.iter().find(|c| c.id == a.to);
            let m = c.and_then(|c| c.modes.iter().find(|m| m.id == a.mode));
            format!("mode {} = {}", c.map_or("?", |c| &c.name), m.map_or("?", |m| &m.name))
        }
        Do::If => {
            let block = |(i, b): (usize, &Block)| match &b.condition {
                Some(_) => format!("{}if {} {{ {} }}", if i > 0 { "else " } else { "" }, worth(&b.condition), does(vars, &b.actions)),
                None => format!("else {{ {} }}", does(vars, &b.actions)),
            };
            a.blocks.iter().enumerate().map(block).collect::<Vec<_>>().join(" ")
        }
        Do::Media => {
            let what = VIDEOS.iter().find(|v| v.1 == a.media).map_or("?", |v| v.0);
            let by = if a.media.starts_with("SKIP_") { format!(" {}", time(if a.media == "SKIP_TO" { a.time } else { a.skip })) } else { String::new() };
            format!("video{to} {what}{by}")
        }
    }
}
