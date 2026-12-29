// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a file shares between its layers: the colours, letters and gradients of its library, what each
//! copy changes of its component, and where layers lead when clicked.
use crate::Xd;
use crate::css::{key, rgba};
use crate::tree::{Tree, about};
use kalka_doc::{Id, decls, name};
use kalka_foreign::{changes, color_css, cut, is_of_letters, items, make_style, num, on, only, px, word};
use kalka_parts::styles::{StyleUse, use_style};
use kalka_parts::variables::{VariableKind, Variables};
use kalka_parts::{Override, instance_of, set_overrides};
use kalka_proto::ease::{Ease, Kind};
use kalka_proto::frame::{Place, Stays, set_place, set_stays};
use kalka_proto::links::add_flow;
use kalka_proto::model::write as write_reactions;
use kalka_proto::{Action, Do, Move, On, Reaction, Transition, Way};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

/// The parts of a library of one kind: what each is called, and what it holds.
fn library<'f>(resources: &'f Value, kind: &str) -> Vec<(&'f str, &'f Value)> {
    let all = items(&resources["meta"]["ux"]["documentLibrary"]["elements"]).iter();
    all.flat_map(|e| items(&e["representations"]).iter().map(move |r| (word(e, "name"), r))).filter(|(_, r)| word(r, "type").contains(kind)).map(|(n, r)| (n, &r["content"])).collect()
}

impl<'f> Xd<'f> {
    /// The colours of the library become variables.
    pub fn read_colors(&mut self) {
        let old = items(&self.resources["meta"]["ux"]["colorSwatches"]).iter().map(|c| ("", c));
        let mut seen = HashSet::new();
        let all: Vec<(String, [f64; 4])> = library(self.resources, "xdcolor")
            .into_iter()
            .chain(old)
            .map(|(n, c)| (n, rgba(c)))
            .filter(|(_, c)| seen.insert(key(*c)))
            .map(|(n, c)| {
                let [r, g, b, a] = key(c);
                // Most have no name of their own: Adobe XD shows what they are.
                let own = if a == 255 { format!("{r:02X}{g:02X}{b:02X}") } else { format!("{r:02X}{g:02X}{b:02X} {}%", cut(c[3] * 100.0, 0)) };
                (if n.trim().is_empty() { own } else { n.trim().to_string() }, c)
            })
            .collect();
        if all.is_empty() {
            return;
        }
        let mut v = Variables::of(&self.d);
        v.add_collection(&mut self.d, "Colors");
        let made: Vec<_> = all.into_iter().map(|(named, c)| (v.add(&mut self.d, 0, &named, VariableKind::Color, &color_css(c)), c)).collect();
        // What each is called in CSS is known once they are written.
        v.save(&mut self.d, "Open");
        for (id, c) in made {
            if let Some(x) = v.get(&id).filter(|x| !x.prop.is_empty()) {
                self.colors.insert(key(c), format!("var({})", x.prop));
            }
        }
    }
    /// Its letters and gradients become styles.
    pub fn read_styles(&mut self) {
        for (named, t) in library(self.resources, "characterstyle") {
            let size = num(&t["fontSize"], 0.0);
            if size <= 0.0 {
                continue;
            }
            let mut css = kalka_foreign::Css::default();
            let (family, face) = (word(t, "fontFamily"), word(t, "fontStyle"));
            self.letters((family, face, size), t, num(&t["charSpacing"], 0.0), &mut css);
            let line = num(&t["lineSpacing"], 0.0);
            css.put("line-height", if line > 0.0 { px(line) } else { crate::text::USUAL.to_string() });
            let says = only(&css.0, is_of_letters);
            if self.typefaces.iter().any(|s| s.1 == says) {
                continue;
            }
            let named = if named.trim().is_empty() { format!("{family} {face} {}", cut(size, 2)) } else { named.trim().into() };
            let style = make_style(&mut self.d, StyleUse::Text, &named, &says);
            self.typefaces.push((style, says))
        }
        for (i, (named, g)) in library(self.resources, "gradient").into_iter().enumerate() {
            let stops: String = items(g).iter().map(|s| format!(", {} {}%", self.color(&s["color"], 1.0), cut(num(&s["stop"], 0.0) * 100.0, 2))).collect();
            if !stops.is_empty() {
                let named = if named.trim().is_empty() { format!("Gradient {}", i + 1) } else { named.trim().into() };
                make_style(&mut self.d, StyleUse::Fill, &named, &format!("background-image: linear-gradient(180deg{stops})"));
            }
        }
    }

    /// What needs all the layers to be there.
    pub fn finish(&mut self, tree: &Tree<'f>, told: &'f Value) {
        let all: Vec<(Id, usize)> = (0..self.written.len()).filter_map(|i| Some((self.d.by_kalka_id(&self.written[i].id)?, i))).collect();
        self.d.begin("Open");
        let mut lists: BTreeMap<Id, Vec<Override>> = BTreeMap::new();
        for (at, i) in &all {
            let (w, at) = (&self.written[*i], *at);
            let n = w.n;
            if word(n, "type") == "text" {
                let says = only(self.d.attr(at, name::STYLE), is_of_letters);
                if let Some((style, _)) = self.typefaces.iter().find(|s| same(&s.1, &says)) {
                    use_style(&mut self.d, at, StyleUse::Text, Some(*style))
                }
            }
            if on(about(w.at), "fixed", false) || on(about(n), "fixed", false) {
                set_stays(&mut self.d, at, Stays::Fixed)
            }
        }
        let places: std::collections::HashMap<&str, &crate::tree::Swap> = tree.swaps.iter().map(|s| (&*s.instance, s)).collect();
        for (at, i) in &all {
            let w = &self.written[*i];
            let Some(source) = Some(&w.from).filter(|f| !f.is_empty()).and_then(|f| self.d.by_kalka_id(f)) else { continue };
            let Some(owner) = instance_of(&self.d, *at) else { continue };
            let swap = places.get(&*w.id);
            let stands = swap.and_then(|s| self.d.by_kalka_id(&s.place));
            let mut fields = changes(&self.d, *at, source, stands, "xd-");
            // A state of a component is called by its values; its instances are called as the component is.
            let named = match word(about(w.n), "symbolId") {
                "" => tree.known(&w.from),
                symbol => tree.components.get(symbol).copied(),
            };
            if named.is_some_and(|s| word(s, "name") != word(w.n, "name")) {
                fields.push("name".into())
            }
            fields.sort_unstable();
            let one = |field: &str, value: Value| Override { node: w.id.clone(), field: field.into(), value };
            lists.entry(owner).or_default().extend(fields.iter().map(|f| one(f, true.into())));
            if let Some((s, around)) = swap.and_then(|s| Some((s, self.d.by_kalka_id(&s.around)?))) {
                lists.entry(around).or_default().extend([one("sourceComponentId", s.place.clone().into()), one("componentId", true.into())])
            }
        }
        for (at, list) in &lists {
            set_overrides(&mut self.d, *at, list)
        }
        for (at, i) in &all {
            let w = &self.written[*i];
            let own = ["guid", "id"].map(|k| word(w.at, k));
            let list = own.iter().chain([&word(w.n, "id")]).find_map(|k| told["interactions"][*k].as_array());
            let reactions: Vec<Reaction> = list.into_iter().flatten().filter_map(|r| self.reaction(r, self.written[*i].corner)).collect();
            if !reactions.is_empty() {
                write_reactions(&mut self.d, *at, &reactions)
            }
        }
        self.d.commit();
        for set in std::mem::take(&mut self.sets) {
            if let Some(at) = self.d.by_kalka_id(&set) {
                kalka_parts::combine(&mut self.d, at);
            }
        }
        if let Some(home) = self.d.by_kalka_id(word(told, "homeArtboard")) {
            self.d.begin("Open");
            add_flow(&mut self.d, 0, home);
            self.d.commit()
        }
    }

    /// `corner`: where the layer is on its artboard.
    fn reaction(&mut self, r: &Value, corner: [f64; 2]) -> Option<Reaction> {
        let p = &r["properties"];
        let to = word(p, "destination");
        let target = self.d.by_kalka_id(to);
        let mut action = match word(r, "action") {
            "artboard-transition" => {
                target?;
                Action::to(Do::Navigate, to)
            }
            "overlay-transition" => {
                set_place(&mut self.d, target?, Place::ByHand);
                let at = &p["overlayPosition"];
                let mut a = Action::to(Do::Overlay, to);
                a.offset = Some(((num(&at["x"], 0.0) - corner[0]) as f32, (num(&at["y"], 0.0) - corner[1]) as f32));
                a
            }
            "state-transition" => {
                let state = self.shown.get(to)?;
                Action::to(Do::ChangeTo, state)
            }
            _ => return None,
        };
        let trigger = match word(r, "triggerEvent") {
            "tap" => On::Click,
            "hover" => On::Hover,
            "drag" => On::Drag,
            _ => return None,
        };
        action.keep_scroll = on(p, "preserveScrollPosition", false);
        let told = word(p, "transition");
        let (kind, side) = told.split_once('-').unwrap_or((told, ""));
        let way = match side {
            "right" => Way::Right,
            "up" => Way::Top,
            "down" => Way::Bottom,
            _ => Way::Left,
        };
        let kind = match kind {
            "dissolve" => Some(Move::Dissolve),
            "slide" => Some(Move::SlideIn),
            "push" => Some(Move::Push),
            "auto" => Some(Move::Smart),
            _ => None,
        };
        let ease = Ease::of(match word(p, "easing") {
            "ease-in" => Kind::In,
            "ease-in-out" => Kind::InOut,
            "linear" | "none" => Kind::Linear,
            "bounce" => Kind::Bouncy,
            _ => Kind::Out,
        });
        action.transition = kind.map(|kind| Transition { kind, way, ease, seconds: num(&p["duration"], 0.3).clamp(0.0, 60.0) as f32, ..Transition::default() });
        Some(Reaction::new(trigger, vec![action]))
    }
}

/// Whether two texts say the same, in whatever order.
fn same(a: &str, b: &str) -> bool {
    decls(a).count() == decls(b).count() && decls(a).all(|x| decls(b).any(|y| x == y))
}
