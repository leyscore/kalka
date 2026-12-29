// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What works in a page once it is a web site: its controls, and the windows and menus its layers open. A control is
//! said to be one by `data-control`; it is on when it has `data-on`, and the sheet says what that changes, read from
//! the variants drawn for it. One small script, [`SCRIPT`], does the rest; it is written only where it has work.
use super::plan::Board;
use super::play;
use crate::html::{Field, Web, shown_kids};
use crate::markup::slug;
use kalka_doc::{Doc, Id, Kind, NONE, name};
use kalka_parts::{Control, Drives, component_of, control_owner, control_properties, control_shown, driven_by, is_instance, set_property, slot_of, value_of};
use kalka_proto::control::Controls;
use kalka_proto::frame::{self, Place};
use kalka_proto::model::{self, Action, Do, On, every};
use std::collections::HashSet;

/// The name of the file, in each target.
pub(super) const FILE: &str = "controls.js";

/// A frame that opens over a page.
pub(super) struct Window {
    pub id: Id,
    pub name: String,
}

/// The first of its actions a click does that a page can do too, among those that need the script.
fn pressed(d: &Doc, layer: Id) -> Option<Action> {
    let all = model::read(d, layer).into_iter().filter(|r| matches!(r.trigger.on, Some(On::Click | On::Press | On::Down | On::Up)));
    all.flat_map(|r| every(&r.actions).into_iter().cloned().collect::<Vec<_>>()).find(|a| matches!(a.kind, Some(Do::Navigate | Do::Url | Do::Back | Do::Close | Do::Overlay | Do::Swap | Do::ScrollTo)))
}
fn target(d: &Doc, a: &Action) -> Option<Id> {
    d.by_kalka_id(&a.to).filter(|i| d.has(*i))
}

/// The frames that only open over others: they are no pages.
pub(super) fn windows(d: &Doc, boards: &mut Vec<Board>) -> Vec<Window> {
    let mut gone = HashSet::new();
    let mut found: Vec<Id> = vec![];
    let Some(page) = boards.first().and_then(|b| d.page_of(b.root.id)) else { return vec![] };
    for layer in d.walk(d.pages()[page].body).filter(|i| d.is_layer(*i)) {
        for a in model::read(d, layer).iter().flat_map(|r| every(&r.actions)) {
            let Some(to) = target(d, a) else { continue };
            match a.kind {
                Some(Do::Navigate) => {
                    gone.insert(d.artboard_of(to));
                }
                Some(Do::Overlay | Do::Swap) if !found.contains(&to) && !d.has_attr(to, name::HIDDEN) && d.artboard_of(to) == Some(to) => found.push(to),
                _ => {}
            }
        }
    }
    // The first page is one whatever opens it.
    let first = boards.first().map(|b| b.root.id);
    found.retain(|w| !gone.contains(&Some(*w)) && Some(*w) != first);
    boards.retain(|b| !found.contains(&b.root.id));
    let mut taken = HashSet::new();
    found.into_iter().map(|id| {
        let base = slug(&d.layer_name(id));
        let base = if base.is_empty() { "window".into() } else { base };
        let name = (1..).map(|n| if n == 1 { base.clone() } else { format!("{base}-{n}") }).find(|n| taken.insert(n.clone())).unwrap_or(base);
        Window { id, name }
    }).collect()
}

impl Window {
    /// What its box says: where it opens, what is behind it.
    pub fn attrs(&self, d: &Doc) -> Vec<(String, String)> {
        let mut out = vec![("class".into(), "window".into()), ("id".into(), format!("window-{}", self.name)), ("data-place".into(), frame::place(d, self.id).word().to_lowercase().replace('_', "-")), ("aria-label".into(), d.layer_name(self.id))];
        if frame::closes_outside(d, self.id) {
            out.push(("closedby".into(), "any".into()))
        }
        out
    }
    pub fn css(&self, d: &Doc) -> String {
        frame::veil(d, self.id).map_or(String::new(), |c| format!("#window-{}::backdrop {{\n  background: {};\n}}\n", self.name, c.css()))
    }
}
pub(super) const WINDOWS: &str = ".window {
  max-width: 100%;
  max-height: 100%;
  margin: auto;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  position: fixed;
  inset: 0;
  z-index: 1;
}
.window::backdrop {
  background: none;
}
.window[data-place^=\"top\"] {
  margin-top: 0;
}
.window[data-place^=\"bottom\"] {
  margin-bottom: 0;
}
.window[data-place$=\"left\"],
.window[data-place=\"manual\"] {
  margin-left: 0;
}
.window[data-place$=\"right\"] {
  margin-right: 0;
}
.window[data-place=\"manual\"] {
  margin-top: 0;
}
";

/// Brings the controls of `screens` to how they start. `d` is a copy: it is changed.
pub(super) fn wake(d: &mut Doc, screens: &[Id]) {
    Controls::default().tend(d, screens)
}

/// Has the layers of `screens` say what they do.
pub(super) fn act(d: &mut Doc, screens: &[Id], windows: &[Window], w: &mut Web) {
    let all: Vec<Id> = screens.iter().flat_map(|s| d.walk(*s).collect::<Vec<_>>()).filter(|i| d.is_layer(*i) && is_seen_in(d, *i)).collect();
    for id in &all {
        opens(d, *id, windows, w)
    }
    for id in all {
        if let Some(c) = control_shown(d, id) {
            control(d, id, &c, w)
        }
    }
    // A group of radios is one stop for the keyboard: on the one that is on.
    let said = |w: &Web, i: Id, k: &str, v: &str| w.attrs.get(&i).is_some_and(|a| a.iter().any(|a| a.0 == k && a.1 == v));
    let groups: Vec<Id> = w.attrs.keys().copied().filter(|i| said(w, *i, "role", "radiogroup")).collect();
    for g in groups {
        let radios: Vec<Id> = d.walk(g).filter(|i| said(w, *i, "role", "radio") && said(w, *i, "tabindex", "0")).collect();
        let stop = radios.iter().position(|i| said(w, *i, "data-on", "")).unwrap_or(0);
        for (_, i) in radios.iter().enumerate().filter(|(n, _)| *n != stop) {
            w.attrs.entry(*i).or_default().iter_mut().filter(|a| a.0 == "tabindex").for_each(|a| a.1 = "-1".into())
        }
    }
    let mut css = std::mem::take(&mut w.more);
    css.push_str(&windows.iter().map(|x| x.css(d)).collect::<String>());
    w.more = css
}
/// Whether a layer shows, or will.
pub(super) fn is_seen_in(d: &Doc, id: Id) -> bool {
    !d.up(id).any(|u| d.has_attr(u, name::HIDDEN) && !is_content(d, u))
}
/// Whether a control hid a layer, which it shows again.
fn is_content(d: &Doc, id: Id) -> bool {
    let of = |up: Id, role: &str| control_shown(d, up).and_then(|c| part(d, up, &c, role));
    d.up(id).skip(1).any(|u| of(u, "content") == Some(id) || of(u, "panels").is_some_and(|p| d.parent(id) == Some(p)))
}

/// A layer that opens a window, closes one, goes back, or leads further down the page.
fn opens(d: &Doc, id: Id, windows: &[Window], w: &mut Web) {
    if play::is_clicked(d, id) {
        return;
    }
    let Some(a) = pressed(d, id) else { return };
    let to = target(d, &a);
    let window = to.and_then(|t| windows.iter().find(|x| x.id == t));
    let mut say = |k: &str, v: String| w.attrs.entry(id).or_default().push((k.into(), v));
    match a.kind {
        Some(Do::Overlay | Do::Swap) => {
            let Some(x) = window else { return };
            say("data-opens", format!("window-{}", x.name));
            say("aria-haspopup", "dialog".into());
            if a.is(Do::Swap) {
                say("data-swaps", String::new())
            }
            if frame::place(d, x.id) == Place::ByHand
                && let Some(o) = a.offset
            {
                say("data-offset", format!("{} {}", o.0, o.1))
            }
        }
        Some(Do::Close) => say("data-closes", String::new()),
        Some(Do::Back) => say("data-back", String::new()),
        Some(Do::ScrollTo) => {
            let Some(t) = to.filter(|t| d.artboard_of(*t) == d.artboard_of(id) && *t != id) else { return };
            let own = d.attr(t, name::ID).to_string();
            let anchor = if own.is_empty() { slug(&d.layer_name(t)) } else { own.clone() };
            if own.is_empty() && !w.attrs.get(&t).is_some_and(|a| a.iter().any(|x| x.0 == "id")) {
                w.attrs.entry(t).or_default().push(("id".into(), anchor.clone()))
            }
            w.links.insert(id, format!("#{anchor}"));
            return;
        }
        _ => return,
    }
    pressable(d, id, w);
    w.works = true
}
/// Says to a keyboard, and to who listens, that a layer is pressed.
pub(super) fn pressable(d: &Doc, id: Id, w: &mut Web) {
    let own = w.attrs.entry(id).or_default();
    let mut say = |k: &str, v: &str| if !own.iter().any(|a| a.0 == k) && !d.node(id).attrs().iter().any(|a| a.name.text() == k) { own.push((k.into(), v.into())) };
    match d.node(id).tag() {
        "a" | "summary" => {}
        "button" => say("type", "button"),
        _ => {
            say("role", "button");
            say("tabindex", "0")
        }
    }
}

/// The frame that plays a part of a control.
fn part(d: &Doc, at: Id, c: &Control, role: &str) -> Option<Id> {
    fn find(d: &Doc, at: Id, slot: &str) -> Option<Id> {
        d.layers(at).find_map(|k| match slot_of(d, k) {
            Some(s) if s == slot => Some(k),
            _ if is_instance(d, k) => None,
            _ => find(d, k, slot),
        })
    }
    find(d, at, &c.tied(role)?.property)
}
/// The layer that shows a text property.
fn words(d: &Doc, at: Id, property: &str) -> Option<Id> {
    d.layers(at).find_map(|k| {
        if d.is_text_layer(k) {
            (driven_by(d, k, Drives::Text).as_deref() == Some(property)).then_some(k)
        } else if is_instance(d, k) {
            None
        } else {
            words(d, k, property)
        }
    })
}

/// A state of a control: how the sheet asks for it, and what is drawn for it.
struct State {
    asks: String,
    /// On or off, when it has both; a look of either otherwise.
    flag: Option<bool>,
    is_look: bool,
    twin: Id,
}
/// What the sheet asks a control that is under the pointer, held, or has the keyboard.
const LOOKS: [(&str, &str); 3] = [("hover", ":hover"), ("focus", ":focus-visible"), ("pressed", ":active")];
const FILLED: &str = ":has(:is(input, textarea):not(:placeholder-shown))";

fn control(d: &mut Doc, id: Id, c: &Control, w: &mut Web) {
    let kind = c.kind.id;
    let Some(owner) = component_of(d, id).and_then(|m| control_owner(d, m)) else { return };
    let all = control_properties(d, owner);
    let read = |role: &str| {
        let t = c.tied(role)?;
        let p = all.iter().find(|p| p.id == t.property)?;
        let now = value_of(d, id, p);
        let is_flag = p.kind == kalka_parts::PropertyKind::Boolean;
        let (on, off) = if is_flag { ("true".to_string(), "false".to_string()) } else { (t.on.clone(), t.off.clone()) };
        Some((p.id.clone(), now == on, on, off))
    };
    let main = match kind {
        "collapsible" => "open",
        "textField" | "textarea" => "filled",
        _ => "value",
    };
    let flag = if matches!(kind, "numberField") { None } else { read(main) };
    let is_field = matches!(kind, "textField" | "textarea" | "numberField");
    let looks = c.looks.as_ref().and_then(|l| Some((all.iter().find(|p| p.id == l.property)?, l)));
    let drawn_off = looks.as_ref().is_some_and(|(p, l)| l.values.get("disabled") == Some(&value_of(d, id, p)));
    let above = d.up(id).skip(1).any(|u| w.off.contains(&u));
    let is_off = drawn_off || above || read("disabled").is_some_and(|f| f.1);
    if is_off {
        w.off.insert(id);
    }
    let looks: Vec<(String, &str, String)> = match looks {
        Some((p, l)) if !is_off => LOOKS.iter().filter_map(|(n, asks)| Some((p.id.clone(), *asks, l.values.get(n)?.clone()))).collect(),
        _ => vec![],
    };
    // A field that is on or off drawn, it shows that it is by what is typed.
    let states = states(d, id, kind, flag.as_ref().filter(|_| !is_off || is_field), &looks);
    let is_on = flag.as_ref().is_some_and(|f| f.1);

    let mut say = |id: Id, k: &str, v: &str| {
        let own = w.attrs.entry(id).or_default();
        if !own.iter().any(|a| a.0 == k) {
            own.push((k.into(), v.into()))
        }
    };
    say(id, "data-control", kind);
    if is_on && !is_field {
        say(id, "data-on", "")
    }
    let on = if is_on { "true" } else { "false" };
    let is_said = !d.text_of(id).trim().is_empty() || d.node(id).attrs().iter().any(|a| a.name.text() == "aria-label");
    let named = d.layer_name(id);
    let stop = if is_off { "-1" } else { "0" };
    match kind {
        "switch" | "checkbox" | "radio" | "toggle" | "button" => {
            say(id, "role", if matches!(kind, "toggle" | "button") { "button" } else { kind });
            if kind != "button" {
                say(id, if kind == "toggle" { "aria-pressed" } else { "aria-checked" }, on)
            }
            say(id, "tabindex", stop);
            if !is_said {
                say(id, "aria-label", &named)
            }
        }
        "radioGroup" => say(id, "role", "radiogroup"),
        "toggleGroup" => say(id, "role", "group"),
        "slider" | "progress" => {
            say(id, "role", if kind == "slider" { "slider" } else { "progressbar" });
            for (k, v) in [("aria-valuemin", c.range.min), ("aria-valuemax", c.range.max), ("aria-valuenow", c.range.start)] {
                say(id, k, &v.to_string())
            }
            if kind == "slider" {
                say(id, "data-step", &c.range.step.to_string());
                say(id, "tabindex", stop)
            }
            if !is_said {
                say(id, "aria-label", &named)
            }
        }
        _ => {}
    }
    if is_off && !matches!(kind, "progress") {
        say(id, "aria-disabled", "true")
    }
    for role in ["trigger", "content", "list", "panels", "track", "range", "thumb", "increment", "decrement"] {
        let Some(p) = part(d, id, c, role) else { continue };
        say(p, "data-part", role);
        match role {
            "trigger" => {
                say(p, "role", "button");
                say(p, "tabindex", stop);
                say(p, "aria-expanded", on)
            }
            "increment" | "decrement" => {
                say(p, "role", "button");
                say(p, "aria-label", if role == "increment" { "+" } else { "-" })
            }
            "content" if !is_on => say(p, "hidden", ""),
            "list" => {
                say(p, "role", "tablist");
                for (n, t) in d.layers(p).enumerate() {
                    say(t, "role", "tab");
                    say(t, "aria-selected", if n == 0 { "true" } else { "false" });
                    say(t, "tabindex", if n == 0 { stop } else { "-1" })
                }
            }
            "panels" => {
                for (n, t) in d.layers(p).enumerate() {
                    say(t, "role", "tabpanel");
                    if n > 0 {
                        say(t, "hidden", "")
                    }
                }
            }
            _ => {}
        }
    }
    if is_field {
        let role = if kind == "numberField" { "text" } else { "value" };
        if let Some(t) = c.tied(role).and_then(|t| words(d, id, &t.property)) {
            let said = d.text_of(t);
            let number = kind == "numberField";
            // Drawn empty, what it says is what to type there.
            let (value, hint) = if number { (c.range.start.to_string(), String::new()) } else if flag.is_some() && !is_on { (String::new(), said) } else { (said, String::new()) };
            if number {
                for (k, v) in [("data-min", c.range.min), ("data-max", c.range.max), ("data-step", c.range.step)] {
                    say(id, k, &v.to_string())
                }
            }
            w.fields.insert(t, Field { lines: kind == "textarea", number, value, hint, name: named, off: is_off });
        }
    }
    // What a control hides is there, for it to show.
    for role in ["content", "panels"] {
        let Some(p) = part(d, id, c, role) else { continue };
        let all: Vec<Id> = if role == "content" { vec![p] } else { d.layers(p).collect() };
        for i in all {
            d.remove_attr(i, name::HIDDEN)
        }
    }
    w.works |= !matches!(kind, "button" | "progress" | "textField" | "textarea");
    wear(d, id, kind, is_on, states, w)
}

/// Draws a control in each of its states, beside the page.
fn states(d: &mut Doc, id: Id, kind: &str, flag: Option<&(String, bool, String, String)>, looks: &[(String, &str, String)]) -> Vec<State> {
    let is_field = matches!(kind, "textField" | "textarea" | "numberField");
    let mut out = vec![];
    let Some(page) = d.page_of(id) else { return out };
    let body = d.pages()[page].body;
    let draw = |d: &mut Doc, set: &[(&str, &str)]| {
        d.begin("Draw a state");
        let twin = d.copy(id);
        d.insert(twin, body, NONE);
        d.commit();
        let mut changed = true;
        for (p, v) in set {
            changed &= set_property(d, twin, p, v);
            d.follow()
        }
        changed.then_some(twin)
    };
    let both: Vec<Option<bool>> = if flag.is_some() { vec![Some(false), Some(true)] } else { vec![None] };
    for f in both {
        let told = flag.zip(f).map(|((p, _, on, off), f)| (p.as_str(), if f { on.as_str() } else { off.as_str() }));
        let asks = match f {
            Some(on) if is_field => if on { FILLED.to_string() } else { format!(":not({FILLED})") },
            Some(true) => "[data-on]".into(),
            Some(false) => ":not([data-on])".into(),
            None => String::new(),
        };
        if f.is_some() && f != flag.map(|x| x.1)
            && let Some(twin) = draw(d, &told.into_iter().collect::<Vec<_>>())
        {
            out.push(State { asks: asks.clone(), flag: f, is_look: false, twin })
        }
        for (p, pseudo, v) in looks {
            let mut set: Vec<(&str, &str)> = told.into_iter().collect();
            set.push((p, v));
            // A field shows it is typed in however it got the keyboard.
            let pseudo = if is_field && *pseudo == ":focus-visible" { ":focus-within" } else { pseudo };
            if let Some(twin) = draw(d, &set).filter(|t| set.iter().all(|(p, v)| value_said(d, *t, p) == *v)) {
                out.push(State { asks: format!("{asks}{pseudo}"), flag: f, is_look: true, twin })
            }
        }
    }
    out
}
/// The value a control has for one of its properties: a set may not have the variant asked for.
fn value_said(d: &Doc, id: Id, property: &str) -> String {
    let all = component_of(d, id).and_then(|m| control_owner(d, m)).map(|o| control_properties(d, o)).unwrap_or_default();
    all.iter().find(|p| p.id == property).map_or(String::new(), |p| value_of(d, id, p))
}

type Pairs = Vec<(Id, Id)>;
/// Pairs the layers of `id` with what they are in its twin, which the sheet asks for by what `root` is with `asks`.
/// Then come the layers that hold others there.
fn pair(d: &Doc, id: Id, twin: Id, (root, asks, flag): (&str, &str, Option<bool>), w: &mut Web) -> (Pairs, Pairs) {
    w.drawn.push(twin);
    let (mut same, mut apart) = (vec![], vec![]);
    let mut next = vec![(id, twin)];
    while let Some((a, b)) = next.pop() {
        let said = if a == id { format!("&{asks}") } else { format!("{root}{asks} &") };
        w.states.entry(a).or_default().push((flag, said, b));
        same.push((a, b));
        let (left, right) = (shown_kids(d, a), shown_kids(d, b));
        if left.len() == right.len() && left.iter().zip(&right).all(|(x, y)| is_like(d, *x, *y)) {
            next.extend(left.into_iter().zip(right).filter(|(x, _)| d.node(*x).kind() == Kind::Element && d.node(*x).tag() != "svg"))
        } else {
            apart.push((a, b))
        }
    }
    (same, apart)
}
/// The same for an instance of a set and one of the variants it becomes. Says which layers are the same in both, and
/// which only that variant holds.
pub(super) fn wear_as(d: &Doc, id: Id, twin: Id, (set, own, name): (&str, &str, &str), w: &mut Web) -> (Pairs, Vec<Id>) {
    let root = format!("[data-turns=\"{set}\"]");
    let (same, apart) = pair(d, id, twin, (&root, &format!("[data-variant=\"{name}\"]"), None), w);
    let word = |v: &str| format!("{set}-{v}");
    let mut only = vec![];
    for (a, b) in apart {
        let (now, all) = w.swaps.entry(a).or_insert_with(|| (word(own), vec![]));
        // A layer holds others because of one thing: a control that is also a variant keeps what is said of the control.
        if *now != word(own) {
            continue;
        }
        all.push((word(name), b));
        only.extend(shown_kids(d, b));
        for v in [own, name] {
            let rule = format!("{root}:not([data-variant=\"{v}\"]) [data-when=\"{}\"] {{\n  display: none !important;\n}}\n", word(v));
            if !w.more.contains(&rule) {
                w.more.push_str(&rule)
            }
        }
    }
    (same, only)
}
/// Pairs the layers of a control with what they are in its states.
fn wear(d: &Doc, id: Id, kind: &str, is_on: bool, states: Vec<State>, w: &mut Web) {
    let root = format!("[data-control=\"{kind}\"]");
    for s in states {
        let own = format!("{root}{}", s.asks);
        for (a, b) in pair(d, id, s.twin, (&root, &s.asks, s.flag), w).1 {
            // Other layers, or other words: both are there, and one is seen. Looks change no more than how it looks.
            if let (Some(flag), false) = (s.flag, s.is_look) {
                let word = |on: bool| format!("{kind}-{}", if on { "on" } else { "off" });
                w.swaps.insert(a, (word(is_on), vec![(word(flag), b)]));
                let rule = format!("{own} [data-when=\"{}\"],\n{root}{} [data-when=\"{}\"] {{\n  display: none !important;\n}}\n", word(is_on), if s.asks.starts_with(":not(") { s.asks[5..s.asks.len() - 1].to_string() } else { format!(":not({})", s.asks) }, word(flag));
                if !w.more.contains(&rule) {
                    w.more.push_str(&rule)
                }
            }
        }
    }
}
/// Whether two layers are the same but for how they look.
fn is_like(d: &Doc, a: Id, b: Id) -> bool {
    let (x, y) = (d.node(a), d.node(b));
    if x.kind() != y.kind() || x.tag() != y.tag() {
        return false;
    }
    if x.kind() != Kind::Element {
        return x.text() == y.text();
    }
    let drawn = x.tag() == "svg" || d.up(a).any(|u| d.node(u).tag() == "svg");
    let own = |id: Id| -> Vec<(String, String)> { d.node(id).attrs().iter().filter(|a| !crate::markup::is_ours(a.name.text()) && (drawn && d.node(id).tag() != "svg" || a.name != name::CLASS && a.name != name::STYLE)).map(|a| (a.name.text().to_string(), a.value.to_string())).collect() };
    if own(a) != own(b) {
        return false;
    }
    if !drawn {
        return true;
    }
    let (l, r) = (shown_kids(d, a), shown_kids(d, b));
    l.len() == r.len() && l.iter().zip(&r).all(|(x, y)| is_like(d, *x, *y))
}

/// The script of a site, with what plays its interactions when it has some.
pub(super) fn script(plays: bool) -> String {
    let own = SCRIPT.trim_end().trim_end_matches("})()");
    if plays { format!("{own}\n{}}})()\n", play::SCRIPT) } else { SCRIPT.into() }
}
/// What controls and windows do. It listens to the page, so what comes later works too.
const SCRIPT: &str = r#"// What is pressed, slid and typed in the controls of the design, and the windows its layers open.
;(() => {
  const CONTROL = '[data-control]'
  const kindOf = (control) => control.dataset.control
  const holder = (element) => element.parentElement?.closest(CONTROL)
  const isOff = (element) => Boolean(element.closest('[aria-disabled="true"]'))
  const part = (control, name) => [...control.querySelectorAll(`[data-part="${name}"]`)].find((found) => found.closest(CONTROL) === control)
  const itemsOf = (group) => [...group.querySelectorAll(CONTROL)].filter((item) => holder(item) === group)
  const groupOf = (control) => {
    const group = holder(control)
    return group && ['radioGroup', 'toggleGroup', 'accordion'].includes(kindOf(group)) ? group : null
  }

  function set(control, on) {
    control.toggleAttribute('data-on', on)
    if (kindOf(control) === 'collapsible') {
      part(control, 'trigger')?.setAttribute('aria-expanded', on)
      const content = part(control, 'content')
      if (content) content.hidden = !on
    }
    if (on && control.getAttribute('role') === 'radio' && groupOf(control)) for (const item of itemsOf(groupOf(control))) item.tabIndex = item === control ? 0 : -1
    for (const name of ['aria-checked', 'aria-pressed']) if (control.hasAttribute(name)) control.setAttribute(name, on)
  }
  function flip(control) {
    // A radio stays on; in a group, the others go off.
    const on = kindOf(control) === 'radio' || !control.hasAttribute('data-on')
    for (const item of groupOf(control) ? itemsOf(groupOf(control)) : [control]) set(item, item === control && on)
    control.dispatchEvent(new Event('change', { bubbles: true }))
  }
  function choose(tab) {
    const tabs = tab.closest('[data-control="tabs"]')
    const all = [...part(tabs, 'list').children]
    all.forEach((other) => {
      other.setAttribute('aria-selected', other === tab)
      other.tabIndex = other === tab ? 0 : -1
      const control = other.matches(CONTROL) ? other : other.querySelector(CONTROL)
      if (control) set(control, other === tab)
    })
    ;[...(part(tabs, 'panels')?.children ?? [])].forEach((panel, n) => (panel.hidden = n !== all.indexOf(tab)))
  }

  /** A number between its ends, on one of its steps. */
  function settled(n, min, max, step) {
    const to = min + Math.round((n - min) / step) * step
    return Math.min(max, Math.max(min, Number(to.toFixed(6))))
  }
  function slide(slider, n) {
    const [min, max] = ['aria-valuemin', 'aria-valuemax'].map((name) => Number(slider.getAttribute(name)))
    const to = settled(n, min, max, Number(slider.dataset.step))
    const gone = `${((to - min) / (max - min)) * 100}%`
    slider.setAttribute('aria-valuenow', to)
    const [thumb, range] = [part(slider, 'thumb'), part(slider, 'range')]
    if (thumb) {
      thumb.style.left = gone
      thumb.style.transform = `translateX(-${gone})`
    }
    if (range) range.style.width = gone
    slider.dispatchEvent(new Event('input', { bubbles: true }))
  }
  function slideTo(slider, x) {
    const [box, thumb] = [part(slider, 'track') ?? slider, part(slider, 'thumb')].map((it) => it?.getBoundingClientRect())
    const half = (thumb?.width ?? 0) / 2
    const [min, max] = ['aria-valuemin', 'aria-valuemax'].map((name) => Number(slider.getAttribute(name)))
    slide(slider, min + Math.min(1, Math.max(0, (x - box.left - half) / (box.width - 2 * half))) * (max - min))
  }
  function count(control, by) {
    const field = control.querySelector('input')
    const { min, max, step } = control.dataset
    const now = Number(field.value.replace(',', '.'))
    const from = field.value.trim() && Number.isFinite(now) ? now : Number(field.was ?? field.defaultValue)
    field.was = field.value = settled(from + by * Number(step), Number(min), Number(max), Number(step))
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }

  function open(id, opener, swaps = 'swaps' in opener.dataset, offset = opener.dataset.offset?.split(' ').map(Number), stays = true) {
    const box = document.getElementById(id)
    if (!box || box.open) return
    const under = opener.closest('dialog.window')
    const from = swaps && under ? under.openedBy ?? opener : opener
    if (from !== opener) under.close()
    box.openedBy = from
    // One a hover opens leaves the page to the pointer.
    if (stays) box.showModal()
    else box.show()
    if (box.dataset.place !== 'manual') return
    const at = from.getBoundingClientRect()
    const [x, y] = offset ?? [0, at.height]
    box.style.left = `${at.left + x}px`
    box.style.top = `${at.top + y}px`
  }
  const isBeside = (box, event) => {
    const at = box.getBoundingClientRect()
    return event.clientX < at.left || event.clientX > at.right || event.clientY < at.top || event.clientY > at.bottom
  }

  /** Does what an element is for. Says whether it is for something. */
  function press(at) {
    if ('opens' in at.dataset) return open(at.dataset.opens, at), true
    const box = at.closest('dialog.window')
    if ('closes' in at.dataset) return box?.close(), true
    if ('back' in at.dataset) return box ? box.close() : history.back(), true
    const control = at.closest(CONTROL)
    if (!control || isOff(control)) return false
    if (at.getAttribute('role') === 'tab') return choose(at), true
    const plays = at.dataset.part
    if (plays === 'trigger' && kindOf(control) === 'collapsible') return flip(control), true
    if (plays === 'increment' || plays === 'decrement') return count(control, plays === 'increment' ? 1 : -1), true
    if (at !== control) return false
    if (['switch', 'checkbox', 'radio', 'toggle'].includes(kindOf(control))) return flip(control), true
    if (control.matches('[data-control$="Field"], [data-control="textarea"]')) return control.querySelector('input, textarea')?.focus(), true
    return false
  }

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented) return
    for (let at = event.target; at instanceof Element; at = at.parentElement) {
      // One inside a tab says that the tab is chosen.
      if (at instanceof HTMLElement && !at.parentElement?.closest('[role="tab"]') && press(at)) return
      if (at.matches('a[href], input, textarea, select')) return
    }
  })
  document.addEventListener('pointerdown', (event) => {
    const box = event.target
    // Where the browser does not know `closedby`.
    if (box instanceof HTMLDialogElement && box.getAttribute('closedby') === 'any' && isBeside(box, event)) return box.close()
    const slider = event.target.closest?.('[data-control="slider"]')
    if (!slider || isOff(slider) || event.button) return
    event.preventDefault()
    slider.focus()
    slideTo(slider, event.clientX)
    const move = (next) => slideTo(slider, next.clientX)
    const end = () => {
      removeEventListener('pointermove', move)
      for (const name of ['pointerup', 'pointercancel']) removeEventListener(name, end)
      slider.dispatchEvent(new Event('change', { bubbles: true }))
    }
    addEventListener('pointermove', move)
    for (const name of ['pointerup', 'pointercancel']) addEventListener(name, end)
  })
  document.addEventListener('keydown', (event) => {
    const at = event.target
    if (!(at instanceof HTMLElement) || event.ctrlKey || event.metaKey || event.altKey) return
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key]
    const next = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    const control = at.closest(CONTROL)
    const go = (all) => {
      const to = all.at((all.indexOf(at) + next) % all.length)
      to.focus()
      press(to)
    }
    if ((event.key === 'Enter' || event.key === ' ') && at.matches('[role][tabindex]:not(button, a[href])')) at.click()
    else if (by && control && !isOff(control) && at === control && kindOf(control) === 'slider') slide(control, Number(control.getAttribute('aria-valuenow')) + by * Number(control.dataset.step))
    else if (next && at.getAttribute('role') === 'tab') go([...at.parentElement.children])
    else if (next && at === control && kindOf(control) === 'radio' && groupOf(control)) go(itemsOf(groupOf(control)).filter((item) => !isOff(item)))
    else if (event.key.startsWith('Arrow') && ['ArrowUp', 'ArrowDown'].includes(event.key) && control && kindOf(control) === 'numberField') count(control, by)
    else return
    event.preventDefault()
  })
  // What is no number gives back the last one there was.
  document.addEventListener('focusout', (event) => {
    const control = event.target.closest?.('[data-control="numberField"]')
    if (control && event.target.matches('input')) count(control, 0)
  })
})()
"#;
