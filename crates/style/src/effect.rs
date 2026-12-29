// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Effects: shadows, blurs, and those CSS has no function for.
use crate::paint::{Blend, is_drawing};
use crate::props::{self, Members, color, color_of, num, num_of, restyle, text_of};
use crate::value::{calls, list, px, show, to_px, variable, words};
use crate::{Rgba, Rules, Said, filter};
use kalka_doc::{Doc, Id};
use serde_json::{Value, json};

macro_rules! kinds {
    ($($id:ident $json:literal $shown:literal),* $(,)?) => {
        #[derive(Clone, Copy, PartialEq, Eq, Debug)]
        pub enum EffectKind { $($id),*, /// Kept as it came.
            Other }
        impl EffectKind {
            pub const ALL: &[EffectKind] = &[$(EffectKind::$id),*];
            pub(crate) fn json(self) -> &'static str { match self { $(EffectKind::$id => $json),*, EffectKind::Other => "" } }
            pub fn name(self) -> &'static str { match self { $(EffectKind::$id => $shown),*, EffectKind::Other => "Effect" } }
            fn of(json: &str) -> EffectKind { match json { $($json => EffectKind::$id,)* _ => EffectKind::Other } }
        }
    };
}
kinds! {
    Drop "DROP_SHADOW" "Drop shadow", Inner "INNER_SHADOW" "Inner shadow", Blur "LAYER_BLUR" "Layer blur",
    Backdrop "BACKGROUND_BLUR" "Background blur", Front "FOREGROUND_BLUR" "Foreground blur",
    Noise "NOISE" "Noise", Texture "TEXTURE" "Texture", Glass "GLASS" "Glass",
}
impl EffectKind {
    pub fn is_shadow(self) -> bool {
        matches!(self, EffectKind::Drop | EffectKind::Inner)
    }
    pub fn is_blur(self) -> bool {
        matches!(self, EffectKind::Blur | EffectKind::Backdrop | EffectKind::Front)
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Effect {
    pub kind: EffectKind,
    pub shown: bool,
    pub color: Rgba,
    pub x: f32,
    pub y: f32,
    pub radius: f32,
    pub spread: f32,
    pub blend: Blend,
    /// The variables a shadow is made of, in the order of CSS: x, y, blur, spread, colour.
    pub follows: [Option<String>; 5],
    /// The settings only some kinds have, by the names of the file, and what is not known here.
    pub more: Members,
}
impl Default for Effect {
    fn default() -> Effect {
        Effect { kind: EffectKind::Drop, shown: true, color: Rgba::of(0x00000040), x: 0.0, y: 4.0, radius: 4.0, spread: 0.0, blend: Blend::Normal, follows: Default::default(), more: Members::new() }
    }
}

impl Effect {
    /// Turns it into another kind, with what a new one starts with.
    pub fn become_kind(&mut self, k: EffectKind) {
        let same = self.kind.is_shadow() && k.is_shadow() || self.kind.is_blur() && k.is_blur();
        self.kind = k;
        if same {
            return;
        }
        let new = Effect::default();
        *self = Effect { kind: k, shown: self.shown, color: self.color, y: if k.is_shadow() { new.y } else { 0.0 }, ..new };
        let start = match k {
            EffectKind::Noise => json!({"noiseType": "MONOTONE", "noiseSize": 0.5, "density": 0.5}),
            EffectKind::Texture => json!({"noiseSize": 0.5, "clipToShape": true}),
            EffectKind::Glass => json!({"refraction": 0.8, "depth": 20, "lightAngle": -45, "lightIntensity": 0.8, "dispersion": 0.5}),
            _ => return,
        };
        if let Value::Object(m) = start {
            self.more = m
        }
    }
    /// A setting only some kinds have.
    pub fn number(&self, key: &str, other: f32) -> f32 {
        num_of(self.more.get(key), other)
    }
    pub fn set_number(&mut self, key: &str, to: f32) {
        self.more.insert(key.into(), num(to));
    }
    pub fn word(&self, key: &str) -> &str {
        text_of(&self.more, key)
    }
    pub fn set_word(&mut self, key: &str, to: &str) {
        self.more.insert(key.into(), to.into());
    }
    /// A blur that grows from one side to the other.
    pub fn is_progressive(&self) -> bool {
        self.kind.is_blur() && self.word("blurType") == "PROGRESSIVE"
    }
    pub fn set_progressive(&mut self, on: bool) {
        self.set_word("blurType", if on { "PROGRESSIVE" } else { "NORMAL" });
        if on {
            self.set_number("startRadius", 0.0);
            self.set_side(2)
        }
    }
    /// The side a growing blur goes to: 0 top, 1 right, 2 bottom, 3 left.
    pub fn side(&self) -> usize {
        let at = |k: &str, c: &str, other: f32| num_of(self.more.get(k).and_then(|o| o.get(c)), other);
        let (x, y) = (at("endOffset", "x", 0.5) - at("startOffset", "x", 0.5), at("endOffset", "y", 1.0) - at("startOffset", "y", 0.0));
        if x.abs() > y.abs() { if x > 0.0 { 1 } else { 3 } } else if y < 0.0 { 0 } else { 2 }
    }
    pub fn set_side(&mut self, side: usize) {
        const ENDS: [(f32, f32); 4] = [(0.5, 0.0), (1.0, 0.5), (0.5, 1.0), (0.0, 0.5)];
        for (k, e) in [("startOffset", ENDS[(side + 2) % 4]), ("endOffset", ENDS[side % 4])] {
            self.more.insert(k.into(), json!({"x": num(e.0), "y": num(e.1)}));
        }
    }

    /// A blur of CSS, and the filter as it is written, for the variable in it. It spreads twice as far as its
    /// number: one that follows a variable is half of it.
    fn of_blur(kind: EffectKind, v: &str, written: &str) -> Effect {
        const HALF: (&str, &str) = ("calc(", " / 2)");
        let whole = |v: &str| v.trim().strip_prefix(HALF.0).and_then(|v| v.strip_suffix(HALF.1)).map(String::from);
        let mut e = Effect { kind, y: 0.0, radius: whole(v).and_then(|w| px(&w)).or_else(|| px(v).map(|r| r * 2.0)).unwrap_or(0.0), ..Effect::default() };
        let mut all = calls(written).filter(|c| c.0 == "blur");
        if let (Some((_, one)), None) = (all.next(), all.next()) {
            e.follows[2] = whole(one).and_then(|w| variable(&w).map(String::from))
        }
        e
    }
    /// One shadow of `box-shadow` or `text-shadow`, and as it is written, for the variables in it.
    fn of_css(v: &str, written: Option<&str>) -> Effect {
        let mut e = Effect { y: 0.0, radius: 0.0, ..Effect::default() };
        let said: Vec<&str> = written.map(|w| words(w).collect()).unwrap_or_default();
        let now: Vec<&str> = words(v).collect();
        let mut n = 0;
        for (i, w) in now.iter().enumerate() {
            // A variable is one word on both sides only when it holds one.
            let follows = said.get(i).filter(|_| said.len() == now.len()).and_then(|s| variable(s)).map(String::from);
            if *w == "inset" {
                e.kind = EffectKind::Inner
            } else if let Some(p) = px(w) {
                match n {
                    0 => e.x = p,
                    1 => e.y = p,
                    2 => e.radius = p,
                    _ => e.spread = p,
                }
                e.follows[n.min(3)] = follows;
                n += 1
            } else if let Some(c) = Rgba::parse(w) {
                e.color = c;
                e.follows[4] = follows
            }
        }
        e
    }
    fn shadow_css(&self, text: bool) -> String {
        let own = [to_px(self.x), to_px(self.y), to_px(self.radius), to_px(self.spread), self.color.css()];
        let mut w: Vec<String> = own.into_iter().zip(&self.follows).map(|(o, f)| f.as_ref().map_or(o, |v| format!("var({v})"))).collect();
        if text {
            w.remove(3);
        } else if self.kind == EffectKind::Inner {
            w.insert(0, "inset".into())
        }
        w.join(" ")
    }
    fn of_json(v: &Value) -> Option<Effect> {
        let mut m = v.as_object()?.clone();
        let kind = EffectKind::of(text_of(&m, "type"));
        let at = |k: &str| num_of(m.get("offset").and_then(|o| o.get(k)), 0.0);
        let mut e = Effect {
            kind,
            shown: m.get("visible").and_then(Value::as_bool).unwrap_or(true),
            color: color_of(m.get("color"), Rgba::of(0x00000040)),
            x: at("x"),
            y: at("y"),
            radius: num_of(m.get("radius"), 0.0).max(0.0),
            spread: num_of(m.get("spread"), 0.0),
            blend: Blend::from_json(&m),
            follows: Default::default(),
            more: Members::new(),
        };
        for k in ["visible", "color", "offset", "radius", "spread"] {
            m.remove(k);
        }
        if kind != EffectKind::Other {
            m.remove("type");
        }
        e.more = m;
        Some(e)
    }
    pub(crate) fn to_json(&self) -> Members {
        let mut m = self.more.clone();
        if self.kind != EffectKind::Other {
            m.insert("type".into(), self.kind.json().into());
        }
        let all = [("visible", self.shown.into()), ("color", color(self.color)), ("offset", json!({"x": num(self.x), "y": num(self.y)})), ("radius", num(self.radius)), ("spread", num(self.spread))];
        for (k, v) in all {
            m.insert(k.into(), v);
        }
        self.blend.to_json(&mut m);
        m
    }
    pub fn is_beyond_css(&self, text_or_drawing: bool) -> bool {
        !self.shown
            || !self.blend.is_plain()
            || !(self.kind.is_shadow() || matches!(self.kind, EffectKind::Blur | EffectKind::Backdrop))
            || self.kind.is_blur() && self.radius <= 0.0 && self.follows[2].is_none()
            || self.is_progressive()
            || text_or_drawing && (self.kind == EffectKind::Inner || self.kind.is_shadow() && self.spread != 0.0)
    }
}

/// The effects of a layer, the lowest first.
pub fn effects(s: Said, id: Id) -> Vec<Effect> {
    if let Some(Value::Array(a)) = props::member(s.doc, id, "effects") {
        return a.iter().filter_map(Effect::of_json).collect();
    }
    let name = if s.doc.is_text_layer(id) && s.doc.text_path(id).is_none() { "text-shadow" } else { "box-shadow" };
    let mut out = vec![];
    let shadows = s.get(id, name);
    if shadows != "none" {
        let all: Vec<&str> = list(&shadows).collect();
        let written: Vec<&str> = list(s.raw(id, name)).collect();
        out.extend(all.iter().enumerate().map(|(i, v)| Effect::of_css(v, written.get(i).copied().filter(|_| written.len() == all.len()))))
    }
    // A blur of CSS, that of a shadow here too, spreads twice as far as its number.
    for (f, v) in calls(&s.get(id, "filter")) {
        match f {
            "drop-shadow" => {
                let e = Effect::of_css(v, None);
                out.push(Effect { radius: e.radius * 2.0, ..e })
            }
            "blur" => out.push(Effect::of_blur(EffectKind::Blur, v, s.raw(id, "filter"))),
            _ => {}
        }
    }
    if let Some((_, said)) = s.last(id, &["backdrop-filter", "-webkit-backdrop-filter"]) {
        out.extend(calls(&s.solve(id, said)).filter(|c| c.0 == "blur").map(|(_, v)| Effect::of_blur(EffectKind::Backdrop, v, said)))
    }
    out
}

/// Writes the effects of a layer of `size`. Inside a step that is open.
pub fn set_effects(d: &mut Doc, rules: &Rules, id: Id, to: &[Effect], size: (f32, f32)) {
    let along = d.text_path(id).is_some();
    let text = d.is_text_layer(id) && !along;
    // The shadow of a drawing is that of its shapes, which only a filter gives.
    let drawing = along || !text && is_drawing(d, id);
    let (mut shadows, mut front, mut behind) = (vec![], vec![], vec![]);
    // What the layer's filter does besides is not ours to take away.
    let said = d.style(id, "filter").to_string();
    front.extend(calls(&said).filter(|c| !matches!(c.0, "blur" | "drop-shadow" | "url")).map(|(f, v)| format!("{f}({v})")));
    for (i, e) in to.iter().enumerate().filter(|e| e.1.shown) {
        let css = filter::css(e, i as u32 + 1, size);
        match e.kind {
            EffectKind::Drop if drawing => front.push(format!("drop-shadow({} {} {} {})", to_px(e.x), to_px(e.y), to_px(e.radius / 2.0), e.color.css())),
            EffectKind::Drop => shadows.push(e.shadow_css(text)),
            EffectKind::Inner if !drawing && !text => shadows.push(e.shadow_css(false)),
            _ => {}
        }
        front.extend(css.front);
        behind.extend(css.behind);
        shadows.extend(css.light.filter(|_| !text && !drawing))
    }
    let name = if text { "text-shadow" } else { "box-shadow" };
    let none = shadows.is_empty();
    restyle(d, id, &[(name, shadows.join(", ")), ("filter", front.join(" ")), ("-webkit-backdrop-filter", String::new()), ("backdrop-filter", behind.join(" "))]);
    if none && !matches!((Said { doc: d, rules }).raw(id, name), "" | "none") {
        // A class still gives one.
        d.set_style(id, name, "none")
    }
    let more = to.iter().any(|e| e.is_beyond_css(text || drawing));
    props::set(d, id, [("effects", more.then(|| to.iter().map(|e| Value::Object(e.to_json())).collect()))])
}

/// Whether an effect is written for the size of its layer, and has to be again when that changes.
pub fn follows_size(e: &Effect) -> bool {
    e.kind == EffectKind::Glass || e.is_progressive()
}

pub(crate) fn blur_css(radius: f32) -> Option<String> {
    (radius > 0.0).then(|| format!("blur({}px)", show(radius / 2.0, 3)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_doc::name;

    fn doc(html: &str) -> (Doc, Id) {
        let mut d = Doc::new();
        d.read_sheet("s.css", ":root{--shade:#0000ff;--far:6px} .s{box-shadow:0 1px 2px red}");
        let (page, _) = d.read_page(&format!("<body>{html}</body>"));
        let id = d.layers(page).next().unwrap();
        (d, id)
    }
    fn read(d: &Doc, id: Id) -> Vec<Effect> {
        effects(Said { doc: d, rules: &Rules::read(d.sheets()) }, id)
    }
    fn write(d: &mut Doc, id: Id, e: &[Effect]) {
        let r = Rules::read(d.sheets());
        set_effects(d, &r, id, e, (200.0, 100.0))
    }

    #[test]
    fn shadows_keep_their_variables() {
        let (mut d, id) = doc("<div style='box-shadow: 0 var(--far) 8px var(--shade), inset 0 0 0 1px rgba(0, 0, 0, 0.5)'></div>");
        let mut e = read(&d, id);
        assert_eq!((e.len(), e[0].y, e[0].color.css(), e[1].kind, e[1].spread), (2, 6.0, "#0000ff".into(), EffectKind::Inner, 1.0));
        e[0].x = 2.0;
        write(&mut d, id, &e);
        assert_eq!(d.style(id, "box-shadow"), "2px var(--far) 8px 0px var(--shade), inset 0px 0px 0px 1px #00000080");
        assert_eq!(read(&d, id), e);
        assert!(!d.has_attr(id, name::KALKA_PROPS));
    }
    #[test]
    fn blurs_are_filters_beside_the_others() {
        let (mut d, id) = doc("<div class='s' style='filter: saturate(2) blur(3px)'></div>");
        let mut e = read(&d, id);
        assert_eq!((e.len(), e[1].kind, e[1].radius), (2, EffectKind::Blur, 6.0));
        e.push(Effect { kind: EffectKind::Backdrop, y: 0.0, radius: 10.0, ..Effect::default() });
        e.remove(0);
        write(&mut d, id, &e);
        assert_eq!((d.style(id, "filter"), d.style(id, "backdrop-filter"), d.style(id, "box-shadow")), ("saturate(2) blur(3px)", "blur(5px)", "none"));
        assert_eq!(read(&d, id), e);
    }
    #[test]
    fn what_css_has_no_word_for_is_kept() {
        let (mut d, id) = doc("<div></div>");
        for k in [EffectKind::Noise, EffectKind::Texture, EffectKind::Glass, EffectKind::Front] {
            let mut e = Effect::default();
            e.become_kind(k);
            e.set_word("mine", "x");
            write(&mut d, id, std::slice::from_ref(&e));
            assert_eq!(read(&d, id), [e], "{k:?}");
            assert!(!d.style(id, "filter").is_empty() || !d.style(id, "backdrop-filter").is_empty());
        }
        let mut e = Effect { kind: EffectKind::Blur, y: 0.0, ..Effect::default() };
        e.set_progressive(true);
        for side in 0..4 {
            e.set_side(side);
            assert_eq!(e.side(), side)
        }
        write(&mut d, id, &[e]);
        assert!(d.style(id, "filter").starts_with("url(\"data:image/svg+xml,"));
        write(&mut d, id, &[]);
        assert_eq!(d.attr(id, name::STYLE), "");
        assert!(!d.has_attr(id, name::KALKA_PROPS));
    }
    #[test]
    fn a_drawing_casts_the_shadow_of_its_shapes() {
        let (mut d, id) = doc("<svg><path/></svg>");
        write(&mut d, id, &[Effect::default()]);
        assert_eq!(d.style(id, "filter"), "drop-shadow(0px 4px 2px #00000040)");
        assert_eq!(read(&d, id), [Effect::default()]);
    }
}
