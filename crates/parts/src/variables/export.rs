// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The variables and the styles in one file of tokens, for other tools. The document's own file has the
//! variables alone: its styles are layers.
use super::tokens::{self, KALKA, Writer, color_token, number, pretty, put, unquoted};
use super::{Collection, Variable, Variables, alias};
use crate::styles::{StyleUse, about_style, styles};
use kalka_doc::{Doc, Id};
use kalka_style::Said;
use kalka_style::effect::{EffectKind, effects};
use kalka_style::letters::font_size;
use kalka_style::paint::{self, Kind};
use kalka_style::props::Members;
use kalka_style::value;
use serde_json::{Value, json};

impl Variables {
    /// `None` when there is nothing to give.
    pub fn export(&self, d: &Doc) -> Option<String> {
        let w = Writer::new(&self.collections);
        let mut found = vec![];
        for (u, group) in [(StyleUse::Fill, "Colors"), (StyleUse::Text, "Typography"), (StyleUse::Effect, "Effects")] {
            for s in styles(d, u) {
                let value = match u {
                    StyleUse::Fill => fill(d, s, &w),
                    StyleUse::Text => Some(words(d, s, &w)),
                    _ => shadow(d, s, &w),
                };
                if let Some((kind, v)) = value {
                    let mut t = json!({ "$type": kind, "$value": v });
                    let about = about_style(d, s);
                    if !about.is_empty() {
                        t["$description"] = about.into()
                    }
                    found.push((format!("{group}/{}", d.layer_name(s)), t))
                }
            }
        }
        if found.is_empty() && self.is_empty() {
            return None;
        }
        let mut set = Members::new();
        // Their places are found as those of variables are.
        let named = Collection { variables: found.iter().map(|(n, _)| Variable { name: n.clone(), ..Variable::default() }).collect(), ..Collection::default() };
        for (path, (_, t)) in tokens::paths(&named).iter().zip(found) {
            put(&mut set, path, t)
        }
        if !set.is_empty() {
            set.insert("$extensions".into(), json!({ KALKA: { "styles": true } }));
        }
        Some(pretty(&w.sets((!set.is_empty()).then_some(set)).into()))
    }
}

/// What follows a variable refers to its token.
fn or(w: &Writer, follows: Option<&str>, own: Value) -> Value {
    follows.and_then(|p| w.reference(p)).map_or(own, Into::into)
}
fn color(c: kalka_style::Rgba) -> Value {
    color_token(&c.css()).unwrap_or(Value::Null)
}
fn px(n: f32) -> Value {
    json!({ "value": number(f64::from((n * 1000.0).round()) / 1000.0), "unit": "px" })
}

/// A plain colour, or a gradient: the format has no picture, and one paint alone.
fn fill(d: &Doc, s: Id, w: &Writer) -> Option<(&'static str, Value)> {
    let all = paint::fills(Said::of(d), s);
    let f = all.iter().rfind(|f| f.shown)?;
    match f.kind {
        Kind::Solid => Some(("color", or(w, f.follows.as_deref(), color(f.ink())))),
        k if k.is_gradient() => {
            let stops = f.stops.iter().map(|x| json!({ "color": color(x.color.with_alpha(x.color.a * f.opacity)), "position": number(f64::from((x.at.clamp(0.0, 1.0) * 1e4).round()) / 1e4) }));
            Some(("gradient", stops.collect()))
        }
        _ => None,
    }
}

fn words(d: &Doc, s: Id, w: &Writer) -> (&'static str, Value) {
    let said = Said::of(d);
    let follows = |name: &str| said.raw(s, name);
    let one = |name: &str, own: Value| or(w, alias(follows(name)), own);
    let size = font_size(said, s);
    let family: Vec<Value> = value::list(&said.get(s, "font-family")).map(|f| unquoted(f).into()).collect();
    let family = match &family[..] {
        [one] => one.clone(),
        _ => family.into(),
    };
    let weight = match &*said.get(s, "font-weight") {
        "" | "normal" => 400.0,
        "bold" => 700.0,
        n => n.parse().unwrap_or(400.0),
    };
    let spacing = said.get(s, "letter-spacing");
    let spacing = value::number(&spacing).map_or(0.0, |(n, unit)| match unit {
        "em" => n * size,
        "%" => n * size / 100.0,
        _ => n,
    });
    let mut v = json!({
        "fontFamily": one("font-family", family),
        "fontSize": one("font-size", px(size)),
        "fontWeight": one("font-weight", number(weight)),
        "letterSpacing": one("letter-spacing", px(spacing)),
    });
    // The format has it as a number of times the size.
    let line = said.get(s, "line-height");
    let times = value::number(&line).and_then(|(n, unit)| match unit {
        "" | "em" => Some(n),
        "%" => Some(n / 100.0),
        "px" if size > 0.0 => Some(n / size),
        _ => None,
    });
    if let Some(n) = times {
        v["lineHeight"] = number(f64::from((n * 1e4).round()) / 1e4)
    }
    ("typography", v)
}

/// The shadows: the format has no blur.
fn shadow(d: &Doc, s: Id, w: &Writer) -> Option<(&'static str, Value)> {
    let all = effects(Said::of(d), s);
    let one = |e: &kalka_style::effect::Effect| {
        let at = |i: usize, own: Value| or(w, e.follows[i].as_deref(), own);
        let mut v = json!({ "color": at(4, color(e.color)), "offsetX": at(0, px(e.x)), "offsetY": at(1, px(e.y)), "blur": at(2, px(e.radius)), "spread": at(3, px(e.spread)) });
        if e.kind == EffectKind::Inner {
            v["inset"] = true.into()
        }
        v
    };
    let mut found: Vec<Value> = all.iter().filter(|e| e.shown && matches!(e.kind, EffectKind::Drop | EffectKind::Inner)).map(one).collect();
    match found.len() {
        0 => None,
        1 => found.pop().map(|v| ("shadow", v)),
        _ => Some(("shadow", found.into())),
    }
}
