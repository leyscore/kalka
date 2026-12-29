// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components, what each copy changes of the layer it copies, and where layers lead when clicked.
use crate::geometry::{Stand, Up, copied_from};
use crate::library::full_name;
use crate::{Component, Penpot, is_copy, num, on};
use kalka_foreign::{changes, items, word};
use kalka_doc::{Id, name};
use kalka_parts::{Override, combine, instance_of, is_set, set_overrides};
use kalka_proto::ease::{Ease, Kind};
use kalka_proto::frame::{Place, Stays, set_closes_outside, set_place, set_stays, set_veil};
use kalka_proto::links::{add_flow, flow_at, set_flow};
use kalka_proto::model::write as write_reactions;
use kalka_proto::{Action, Do, Move, On, Reaction, Transition, Way};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};

impl<'f> Penpot<'f> {
    pub fn know_components(&mut self, all: &'f [(&'f str, Value)]) {
        let by_page: HashMap<(&str, &str), usize> = self.pages.iter().enumerate().map(|(i, p)| ((&*p.file, word(&p.about, "id")), i)).collect();
        for (f, c) in all.iter().filter(|c| !on(&c.1, "deleted")) {
            let (id, main) = (word(c, "id"), word(c, "mainInstanceId"));
            let Some(page) = by_page.get(&(*f, word(c, "mainInstancePage"))).copied().filter(|p| self.pages[*p].shapes.contains_key(main)) else { continue };
            let n = &self.pages[page].shapes[main];
            // Its set says its values by itself, once it holds more than this one.
            let set = self.pages[page].shapes.get(word(n, "variantId")).filter(|s| on(s, "isVariantContainer") && items(&s["shapes"]).len() > 1);
            let values: Vec<String> = items(&c["variantProperties"]).iter().map(|p| [word(p, "name"), word(p, "value")].map(|s| s.replace([',', '='], " ").trim().to_string())).filter(|p| !p[0].is_empty()).map(|[k, v]| format!("{k}={v}")).collect();
            let values = if set.is_some() { values.join(", ") } else { String::new() };
            self.mains.insert((page, main), (f, id));
            self.components.insert((f, id), Component { name: full_name(c), page, main, values });
        }
    }

    /// The id here of the layer a copy copies: what the start of a copy names, when the file has no such layer.
    pub fn source(&self, n: &'f Value, up: Up<'f>) -> String {
        let from = copied_from(n);
        let of = |n: &'f Value| self.components.get(&(word(n, "componentFile"), word(n, "componentId")));
        let own = if is_copy(n) { of(n) } else { None };
        let homes = self.homes.get(from).map_or(&[][..], |h| h);
        let near = own.or_else(|| up.head.and_then(of)).map(|c| c.page);
        let page = near.filter(|p| homes.contains(p)).or_else(|| homes.first().copied());
        match (page, own) {
            (Some(p), _) => self.id_of(p, from),
            (None, Some(c)) => self.id_of(c.page, c.main),
            _ if is_copy(n) => word(n, "componentId").into(),
            _ => String::new(),
        }
    }

    /// What needs all the layers to be there.
    pub fn finish(&mut self) {
        let bodies: Vec<Id> = self.d.pages().iter().filter(|p| !p.internal).map(|p| p.body).collect();
        let all: Vec<Id> = bodies.iter().flat_map(|b| self.d.walk(*b).skip(1)).filter(|i| self.d.has_attr(*i, name::KALKA_ID)).collect();
        let of = |s: &Self, i: Id| s.nodes.get(s.d.attr(i, name::KALKA_ID)).copied();
        self.d.begin("Open");
        for i in &all {
            if let Some((page, n)) = of(self, *i) {
                self.page = page;
                if word(n, "type") == "text" {
                    self.share(page, n, *i)
                }
            }
        }
        let mut lists: BTreeMap<Id, Vec<Override>> = BTreeMap::new();
        for i in &all {
            if let Some((_, n)) = of(self, *i) {
                self.compare(*i, n, &mut lists)
            }
        }
        for (i, list) in &lists {
            set_overrides(&mut self.d, *i, list)
        }
        for i in &all {
            if let Some((page, n)) = of(self, *i) {
                self.lead(page, n, *i);
                if on(n, "fixedScroll") {
                    set_stays(&mut self.d, *i, Stays::Fixed)
                }
            }
        }
        self.d.commit();
        for i in &all {
            if of(self, *i).is_some_and(|(_, n)| on(n, "isVariantContainer")) && !is_set(&self.d, *i) {
                combine(&mut self.d, *i);
            }
        }
        self.d.begin("Open");
        for (page, p) in self.pages.iter().enumerate() {
            let flows = p.about["flows"].as_object().into_iter().flatten().map(|f| f.1).chain(items(&p.about["flows"]));
            for f in flows {
                let Some(at) = self.d.by_kalka_id(&self.id_of(page, word(f, "startingFrame"))) else { continue };
                let body = self.d.up(at).last();
                let Some(on_page) = self.d.pages().iter().position(|p| Some(p.body) == body) else { continue };
                add_flow(&mut self.d, on_page, at);
                if let Some(mut made) = flow_at(&self.d, at).filter(|_| !word(f, "name").is_empty()) {
                    made.name = word(f, "name").into();
                    set_flow(&mut self.d, &made)
                }
            }
        }
        self.d.commit()
    }

    /// Notes what a copy has that the layer it copies has not. Its instance keeps that when the component changes.
    fn compare(&self, at: Id, n: &Value, lists: &mut BTreeMap<Id, Vec<Override>>) {
        let d = &self.d;
        let props = d.attr(at, name::KALKA_PROPS);
        if !props.contains("componentId") {
            return;
        }
        let link = serde_json::from_str::<Value>(props).ok().and_then(|p| p["componentId"].as_str().map(String::from));
        let Some((owner, source)) = instance_of(d, at).zip(link.and_then(|l| d.by_kalka_id(&l))) else { return };
        let head = is_copy(n);
        let own = d.attr(at, name::KALKA_ID);
        let mut fields: Vec<String> = vec![];
        let mut add = |f: &str| {
            if !fields.iter().any(|x| x == f) {
                fields.push(f.into())
            }
        };
        let touched = |group: &str| items(&n["touched"]).iter().any(|t| t.as_str() == Some(group));
        let its = self.nodes.get(d.attr(source, name::KALKA_ID)).map_or(&Value::Null, |x| x.1);
        if word(n, "name") != word(its, "name") && (!head || touched("name-group")) {
            add("name")
        }
        // One that shows another component than its place was made with.
        let swapped = items(&n["touched"]).iter().filter_map(Value::as_str).find_map(|t| t.strip_prefix("swap-slot-")).filter(|_| head);
        let around = d.parent(at).and_then(|p| instance_of(d, p));
        let slot = swapped.zip(around).and_then(|(slot, around)| {
            let of = self.nodes.get(d.attr(around, name::KALKA_ID)).and_then(|(_, n)| self.components.get(&(word(n, "componentFile"), word(n, "componentId"))));
            let homes = self.homes.get(slot).map_or(&[][..], |h| h);
            let page = of.map(|c| c.page).filter(|p| homes.contains(p)).or_else(|| homes.first().copied());
            d.by_kalka_id(&self.id_of(page?, slot))
        });
        for f in changes(d, at, source, slot, "penpot-") {
            add(&f)
        }
        fields.sort_unstable();
        let list = |fields: Vec<String>| fields.into_iter().map(|field| Override { node: own.into(), field, value: Value::Bool(true) });
        lists.entry(owner).or_default().extend(list(fields));
        if let (Some(slot), Some(around)) = (slot, around) {
            let one = |field: &str, value: Value| Override { node: own.into(), field: field.into(), value };
            lists.entry(around).or_default().extend([one("sourceComponentId", d.attr(slot, name::KALKA_ID).into()), one("componentId", true.into())])
        }
    }

    // ---- where layers lead

    fn lead(&mut self, page: usize, n: &Value, at: Id) {
        let mut all = vec![];
        for i in items(&n["interactions"]) {
            let to = self.id_of(page, word(i, "destination"));
            let target = self.d.by_kalka_id(&to);
            let kind = match word(i, "actionType") {
                "navigate" => Do::Navigate,
                "open-overlay" | "toggle-overlay" => Do::Overlay,
                "close-overlay" => Do::Close,
                "prev-screen" => Do::Back,
                "open-url" => Do::Url,
                _ => continue,
            };
            let mut action = match kind {
                Do::Url => {
                    let url = word(i, "url").trim();
                    if !url.starts_with("http://") && !url.starts_with("https://") {
                        continue;
                    }
                    Action::address(url)
                }
                Do::Navigate | Do::Overlay => {
                    let Some(_) = target else { continue };
                    Action::to(kind, &to)
                }
                _ => Action::new(kind),
            };
            action.keep_scroll = on(i, "preserveScroll");
            action.transition = moves(&i["animation"]);
            if let (Do::Overlay, Some(target)) = (kind, target) {
                let place = match word(i, "overlayPosType") {
                    "top-left" => Place::TopLeft,
                    "top-right" => Place::TopRight,
                    "top-center" => Place::Top,
                    "bottom-left" => Place::BottomLeft,
                    "bottom-right" => Place::BottomRight,
                    "bottom-center" => Place::Bottom,
                    "manual" => Place::ByHand,
                    _ => Place::Center,
                };
                if place == Place::ByHand {
                    // It counts from another layer than the one clicked.
                    let shapes = &self.pages[page].shapes;
                    let from = shapes.get(word(i, "positionRelativeTo")).or_else(|| shapes.get(word(n, "frameId"))).map_or([0.0; 2], |f| Stand::of(f).corner());
                    let (own, p) = (Stand::of(n).corner(), &i["overlayPosition"]);
                    action.offset = Some(((from[0] + num(&p["x"], 0.0) - own[0]) as f32, (from[1] + num(&p["y"], 0.0) - own[1]) as f32))
                }
                set_place(&mut self.d, target, place);
                if on(i, "closeClickOutside") {
                    set_closes_outside(&mut self.d, target, true)
                }
                if on(i, "backgroundOverlay") {
                    set_veil(&mut self.d, target, true)
                }
            }
            let trigger = match word(i, "eventType") {
                "click" => On::Click,
                "mouse-press" => On::Down,
                "mouse-over" => On::Hover,
                "mouse-enter" => On::Enter,
                "mouse-leave" => On::Leave,
                "after-delay" => On::Delay,
                _ => continue,
            };
            let mut one = Reaction::new(trigger, vec![action]);
            one.trigger.delay = (num(&i["delay"], 600.0) / 1000.0) as f32;
            all.push(one)
        }
        if !all.is_empty() {
            write_reactions(&mut self.d, at, &all)
        }
    }
}

fn moves(a: &Value) -> Option<Transition> {
    let way = match word(a, "direction") {
        "left" => Way::Left,
        "up" => Way::Top,
        "down" => Way::Bottom,
        _ => Way::Right,
    };
    let kind = match word(a, "animationType") {
        "dissolve" => Move::Dissolve,
        "push" => Move::Push,
        "slide" if word(a, "way") == "out" => Move::SlideOut,
        "slide" => Move::SlideIn,
        _ => return None,
    };
    let ease = Ease::of(match word(a, "easing") {
        "ease-in" => Kind::In,
        "ease-out" => Kind::Out,
        "ease" | "ease-in-out" => Kind::InOut,
        _ => Kind::Linear,
    });
    Some(Transition { kind, way, ease, seconds: (num(&a["duration"], 300.0) / 1000.0) as f32, ..Transition::default() })
}
