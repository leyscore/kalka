// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Animations, for agents: to change the ones there are without writing the HTML again. New ones they write as
//! CSS, which the timeline reads by itself.
use crate::desk::{Args, Desk};
use kalka_doc::{Doc, Id};
use kalka_proto::css;
use kalka_proto::keys::{Key, LAST, Pace, Track, Turns, Value, What, two};
use kalka_proto::line::{self, Row};
use kalka_proto::motion::{Motion, Preset};
use kalka_style::Rgba;
use kalka_style::value::{self, show};

type Size<'a> = &'a dyn Fn(Id) -> Option<(f32, f32)>;

/// `animate_layers`: all or nothing.
pub fn animate(desk: &mut dyn Desk, a: &Args) -> Result<String, String> {
    let ids = a.layers(desk.doc(), "ids")?;
    let gap = a.number("stagger").unwrap_or(0.0).max(0.0);
    let tracks = match a.0.get("keys") {
        None | Some(serde_json::Value::Null) => vec![],
        Some(k) => k.as_object().ok_or("keys is an object: { \"opacity\": \"0ms 0 out, 600ms 1\" }.")?.iter().map(|(what, keys)| track(what, keys.as_str().unwrap_or(""))).collect::<Result<Vec<_>, _>>()?,
    };
    let preset = if a.has("preset") { Some(preset(a.text("preset")?)?) } else { None };
    let ease = if a.has("ease") { Some(pace(a.text("ease")?)?) } else { None };
    let turns = if a.has("repeat") { Some(repeat(a)?) } else { None };
    let sizes: Vec<_> = ids.iter().map(|i| desk.rect_of(*i).map(|r| (r.w, r.h))).collect();
    // The first says when the others start.
    let mut start = a.number("start");
    let d = desk.doc_mut();
    for (i, (id, size)) in ids.iter().zip(sizes).enumerate() {
        let id = *id;
        let mut r = Row::read(d, id, size);
        if a.yes("remove") {
            r = r.keyed(vec![])
        }
        if let Some(m) = preset {
            Row { preset: Some(m), own: vec![], ..r.keyed(vec![]) }.write(d);
            r = Row::read(d, id, size)
        }
        if !tracks.is_empty() {
            let mut all = if r.whole { vec![] } else { r.tracks.clone() };
            for (what, new) in &tracks {
                all.retain(|t| t.what != *what);
                all.extend(new.clone().map(|t| if *what == What::Draw { drawn(d, id, t) } else { t }))
            }
            r = r.keyed(all)
        }
        if r.span.is_none() && !a.yes("remove") && r.preset.is_none() {
            return Err(format!("{} does not move yet: give it keys or a preset.", d.layer_name(id)));
        }
        if (ease.is_some() || turns.is_some()) && r.whole {
            return Err(format!("{} plays whole, keys cannot say how: change its CSS with edit_html, or give it new keys.", d.layer_name(id)));
        }
        if let Some(p) = ease {
            let all = r.tracks.iter().cloned().map(|mut t| {
                t.keys.iter_mut().for_each(|k| k.pace = p);
                t
            });
            r = r.keyed(all.collect())
        }
        if let Some(n) = turns {
            r = r.keyed(r.tracks.iter().cloned().map(|t| t.turning(n)).collect())
        }
        if let Some(span) = r.span.clone() {
            let from = *start.get_or_insert(span.start as f32) + gap * i as f32;
            let from = if a.has("start") || gap > 0.0 { from.clamp(0.0, LAST as f32).round() as u32 } else { span.start };
            let long = a.number("duration").map_or(span.end - span.start, |n| n.clamp(1.0, LAST as f32).round() as u32);
            if (from..from + long) != span {
                r = r.played(from..from + long)
            }
        }
        r.write(d)
    }
    Ok(ids.iter().map(|i| told(desk.doc(), *i, &|i| size(desk, i))).collect::<Vec<_>>().join("\n"))
}
/// `get_animations`.
pub fn read(desk: &dyn Desk, a: &Args) -> Result<String, String> {
    let d = desk.doc();
    let top = if a.has("id") { vec![a.layer(d, "id")?] } else { d.layers(d.pages()[desk.page()].body).collect() };
    let sized: Size = &|i| size(desk, i);
    let all: Vec<String> = top.into_iter().flat_map(|t| line::rows(d, t, &[], sized)).map(|r| told(d, r.id, sized)).collect();
    Ok(if all.is_empty() { "Nothing moves here.".into() } else { all.join("\n") })
}
fn size(desk: &dyn Desk, id: Id) -> Option<(f32, f32)> {
    desk.rect_of(id).map(|r| (r.w, r.h))
}

/// One line for a layer, in the words `animate_layers` takes.
fn told(d: &Doc, id: Id, size: Size) -> String {
    let r = Row::read(d, id, size(id));
    let mut out = format!("{} ({}): ", d.layer_name(id), crate::id_of(d, id));
    let Some(span) = &r.span else {
        return out + if r.preset.is_some() { "follows the scroll" } else { "still" };
    };
    out += &format!("{} to {}ms", span.start, span.end);
    if let Some(m) = r.preset {
        return out + &format!(", preset {}", word(m.preset));
    }
    if !r.own.is_empty() {
        return out + ", CSS that keys cannot say";
    }
    for t in &r.tracks {
        let keys: Vec<String> = t.keys.iter().map(|k| format!("{}ms {} {}", k.at, value_told(t.what, k.v), pace_told(k.pace))).collect();
        out += &format!("; {}: {}", t.what.word(), keys.join(", "));
        let n = t.turns;
        if n != Turns::ONCE {
            out += &format!(" (repeat {}{})", if n.is_endless() { "loop".into() } else { show(n.count, 0) }, if n.back { " back" } else { "" })
        }
    }
    out
}

fn word(p: Preset) -> &'static str {
    p.word().trim_start_matches("kalka-")
}
fn preset(said: &str) -> Result<Motion, String> {
    let p = Preset::ALL.iter().copied().find(|p| word(*p) == said).ok_or_else(|| format!("There is no preset {said:?}. They are: {}.", Preset::ALL.iter().map(|p| word(*p)).collect::<Vec<_>>().join(", ")))?;
    Ok(Motion::new(p))
}
fn repeat(a: &Args) -> Result<Turns, String> {
    let said = a.0.get("repeat").map(|v| v.as_str().map_or_else(|| v.to_string(), str::to_string)).unwrap_or_default();
    let mut to = Turns::ONCE;
    for w in said.split_whitespace() {
        match w {
            "once" => {}
            "loop" => to.count = f32::INFINITY,
            "back" => to.back = true,
            n => to.count = n.parse::<u16>().ok().filter(|n| (1..=1000).contains(n)).map(f32::from).ok_or("repeat is once, loop, or how many times; with back, every other turn goes back: \"loop back\".")?,
        }
    }
    Ok(to)
}

/// `0ms 0 40 out, 600ms 0 0`; nothing takes the track away.
fn track(what: &str, said: &str) -> Result<(What, Option<Track>), String> {
    let w = What::of(what).ok_or_else(|| format!("There is no property {what:?}. They are: {}.", What::ALL.iter().map(|w| w.word()).collect::<Vec<_>>().join(", ")))?;
    let wrong = |k: &str| format!("{k:?} is no key of {what}: a time, its value, then how it goes on, as in \"0ms {} out\".", value_told(w, w.rest()));
    let mut keys = vec![];
    for k in value::list(said) {
        let words: Vec<&str> = value::words(k).collect();
        let (at, unit) = words.first().and_then(|t| value::number(t)).ok_or_else(|| wrong(k))?;
        let at = if unit == "s" { at * 1000.0 } else { at };
        let many = if w == What::Draw || matches!(w, What::Fill | What::Ink) { 1 } else { w.parts() };
        let v = words.get(1..=many).and_then(|v| read_value(w, v)).filter(|_| (0.0..=LAST as f32).contains(&at)).ok_or_else(|| wrong(k))?;
        let rest = words[many + 1..].join(" ");
        keys.push(Key { at: at.round() as u32, v, pace: if rest.is_empty() { Pace::Out } else { pace(&rest)? } })
    }
    Ok((w, Track::new(w, keys)))
}
fn read_value(w: What, said: &[&str]) -> Option<Value> {
    if matches!(w, What::Fill | What::Ink) {
        let c = Rgba::parse(said[0])?;
        return Some([c.r * 255.0, c.g * 255.0, c.b * 255.0, c.a]);
    }
    let n = |s: &str| value::number(s).map(|(n, unit)| if unit == "%" { n / 100.0 } else { n }).filter(|n| n.abs() < 1e6);
    Some(two(n(said[0])?, said.get(1).map_or(Some(0.0), |s| n(s))?))
}
/// A drawn line knows how long it is.
fn drawn(d: &Doc, id: Id, mut t: Track) -> Track {
    let long = css::longest(d, id);
    t.keys.iter_mut().for_each(|k| k.v = two(k.v[0].clamp(0.0, 1.0), long));
    t
}
fn value_told(w: What, v: Value) -> String {
    match w {
        What::Fill | What::Ink => Rgba { r: v[0] / 255.0, g: v[1] / 255.0, b: v[2] / 255.0, a: v[3] }.css(),
        What::Draw => show(v[0], 3),
        _ => v[..w.parts()].iter().map(|n| show(*n, 3)).collect::<Vec<_>>().join(" "),
    }
}

/// The words for a pace; those of CSS do too.
const PACES: [(&str, Pace); 7] = [("even", Pace::Even), ("in", Pace::In), ("out", Pace::Out), ("both", Pace::Both), ("bounce", Pace::Bounces), ("hold", Pace::Hold), ("spring", Pace::Spring(0.5))];
fn pace(said: &str) -> Result<Pace, String> {
    let said = said.trim();
    if let Some(p) = PACES.iter().find(|p| p.0 == said) {
        return Ok(p.1);
    }
    let number = |of: &str| said.strip_prefix(of).and_then(|n| n.trim().parse::<f32>().ok());
    if let Some(b) = number("spring ") {
        return Ok(Pace::Spring(b.clamp(0.0, 1.0)));
    }
    if let Some(n) = number("steps ") {
        return Ok(Pace::Steps(n.clamp(1.0, 60.0) as u8));
    }
    css::pace(said).ok_or_else(|| format!("{said:?} is no ease: even, in, out, both, spring 0.5, bounce, steps 4, hold or cubic-bezier()."))
}
fn pace_told(p: Pace) -> String {
    match p {
        Pace::Spring(b) => format!("spring {}", show(b, 2)),
        Pace::Steps(n) => format!("steps {n}"),
        Pace::Curve(c) => format!("cubic-bezier({})", c.map(|n| show(n, 2)).join(",")),
        _ => PACES.iter().find(|x| x.1 == p).map_or("out", |x| x.0).into(),
    }
}
