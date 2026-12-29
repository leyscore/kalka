// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The look of an element said by its classes, one for each property, as sites made with Tailwind do: the class that
//! says a property is found at each width, and another takes its place.
use super::css::{WIDTHS, over};
use super::files::File;
use super::markup::{Node, Val};
use super::style::{Class, Splice, classed};
use crate::model::{Size, State};
use std::ops::Range;

const STEPS: [(&str, f64); 5] = [("sm", 640.0), ("md", 768.0), ("lg", 1024.0), ("xl", 1280.0), ("2xl", 1536.0)];

/// The properties a class says, by its name without what it is only for. Nothing when it is not one of these.
fn says(c: &str) -> Vec<&'static str> {
    let c = c.trim_start_matches('-');
    if let Some(x) = c.strip_prefix('[').and_then(|x| x.split_once(':')) {
        return KNOWN.iter().filter(|k| **k == x.0).copied().collect();
    }
    let (head, rest) = c.split_once('-').unwrap_or((c, ""));
    let size = |r: &str| matches!(r, "xs" | "sm" | "base" | "lg" | "xl") || r.strip_suffix("xl").is_some_and(|n| n.parse::<u8>().is_ok());
    let held = rest.strip_prefix('[').or(rest.strip_prefix('('));
    let length = |v: &str| v.starts_with("length:") || v.starts_with(|c: char| c.is_ascii_digit() || c == '.') || ["clamp(", "calc(", "min(", "max("].iter().any(|f| v.starts_with(f));
    let one: &'static str = match c {
        "block" | "inline-block" | "inline" | "flex" | "inline-flex" | "grid" | "inline-grid" | "hidden" | "contents" | "table" | "flow-root" => "display",
        "static" | "fixed" | "absolute" | "relative" | "sticky" => "position",
        "uppercase" | "lowercase" | "capitalize" | "normal-case" => "text-transform",
        "underline" | "overline" | "line-through" | "no-underline" => "text-decoration-line",
        "italic" | "not-italic" => "font-style",
        "visible" | "invisible" => "visibility",
        "truncate" => return vec!["overflow", "text-overflow", "white-space"],
        "grow" | "shrink" => return if head == "grow" { vec!["flex-grow"] } else { vec!["flex-shrink"] },
        _ => match head {
            "p" => "padding",
            "px" => return vec!["padding-left", "padding-right"],
            "py" => return vec!["padding-top", "padding-bottom"],
            "pt" => "padding-top",
            "pr" => "padding-right",
            "pb" => "padding-bottom",
            "pl" => "padding-left",
            "m" => "margin",
            "mx" => return vec!["margin-left", "margin-right"],
            "my" => return vec!["margin-top", "margin-bottom"],
            "mt" => "margin-top",
            "mr" => "margin-right",
            "mb" => "margin-bottom",
            "ml" => "margin-left",
            "w" => "width",
            "h" => "height",
            "size" => return vec!["width", "height"],
            "z" => "z-index",
            "top" => "top",
            "right" => "right",
            "bottom" => "bottom",
            "left" => "left",
            "inset" if rest.starts_with("x-") => return vec!["left", "right"],
            "inset" if rest.starts_with("y-") => return vec!["top", "bottom"],
            "inset" => "inset",
            "opacity" => "opacity",
            "leading" => "line-height",
            "tracking" => "letter-spacing",
            "whitespace" => "white-space",
            "aspect" => "aspect-ratio",
            "shadow" if rest.is_empty() || size(rest) || matches!(rest, "none" | "inner" | "2xs") || held.is_some_and(|v| !v.starts_with(['#', 'c'])) => "box-shadow",
            "overflow" => "overflow",
            "blur" => "filter",
            "cursor" => "cursor",
            "basis" => "flex-basis",
            "grow" => "flex-grow",
            "shrink" => "flex-shrink",
            "gap" if rest.starts_with("x-") => "column-gap",
            "gap" if rest.starts_with("y-") => "row-gap",
            "gap" => "gap",
            "min" if rest.starts_with("w-") => "min-width",
            "min" if rest.starts_with("h-") => "min-height",
            "max" if rest.starts_with("w-") => "max-width",
            "max" if rest.starts_with("h-") => "max-height",
            "items" => "align-items",
            "self" => "align-self",
            "justify" if !rest.starts_with("items") && !rest.starts_with("self") => "justify-content",
            "content" if held.is_none() => "align-content",
            "grid" if rest.starts_with("cols") => "grid-template-columns",
            "grid" if rest.starts_with("rows") => "grid-template-rows",
            "object" => if ["contain", "cover", "fill", "none", "scale-down"].contains(&rest) { "object-fit" } else { "object-position" },
            "flex" => match rest {
                "row" | "col" | "row-reverse" | "col-reverse" => "flex-direction",
                "wrap" | "nowrap" | "wrap-reverse" => "flex-wrap",
                _ => "flex",
            },
            "text" => match rest {
                "left" | "center" | "right" | "justify" | "start" | "end" => "text-align",
                "wrap" | "nowrap" | "balance" | "pretty" => "text-wrap",
                "ellipsis" | "clip" => "text-overflow",
                r if size(r.split('/').next().unwrap_or(r)) => return vec!["font-size", "line-height"],
                _ if held.is_some_and(length) => "font-size",
                _ => "color",
            },
            "font" => match rest {
                "thin" | "extralight" | "light" | "normal" | "medium" | "semibold" | "bold" | "extrabold" | "black" => "font-weight",
                _ if held.is_some_and(|v| v.starts_with(|c: char| c.is_ascii_digit()) || v.starts_with("weight:")) => "font-weight",
                _ => "font-family",
            },
            "bg" => match rest {
                "cover" | "contain" | "auto" => "background-size",
                "fixed" | "local" | "scroll" => "background-attachment",
                "repeat" | "no-repeat" | "repeat-x" | "repeat-y" => "background-repeat",
                "center" | "top" | "bottom" | "left" | "right" => "background-position",
                "none" => "background-image",
                r if r.starts_with("gradient") || r.starts_with("linear") || r.starts_with("radial") || r.starts_with("conic") || r.starts_with("[url") || r.starts_with("[linear") || r.starts_with("[radial") => "background-image",
                r if r.starts_with("clip") || r.starts_with("blend") || r.starts_with("origin") || r.starts_with("opacity") => return vec![],
                _ => "background-color",
            },
            "rounded" => match rest.split('-').next().unwrap_or("") {
                "t" => return vec!["border-top-left-radius", "border-top-right-radius"],
                "b" => return vec!["border-bottom-left-radius", "border-bottom-right-radius"],
                "l" => return vec!["border-top-left-radius", "border-bottom-left-radius"],
                "r" => return vec!["border-top-right-radius", "border-bottom-right-radius"],
                "tl" => "border-top-left-radius",
                "tr" => "border-top-right-radius",
                "bl" => "border-bottom-left-radius",
                "br" => "border-bottom-right-radius",
                _ => "border-radius",
            },
            "border" => match rest.split('-').next().unwrap_or("") {
                "" | "0" | "2" | "4" | "8" => "border-width",
                "solid" | "dashed" | "dotted" | "double" | "none" => "border-style",
                "collapse" | "separate" | "spacing" => return vec![],
                "t" => "border-top-width",
                "b" => "border-bottom-width",
                "l" => "border-left-width",
                "r" => "border-right-width",
                "x" => return vec!["border-left-width", "border-right-width"],
                "y" => return vec!["border-top-width", "border-bottom-width"],
                _ if held.is_some_and(length) => "border-width",
                _ => "border-color",
            },
            _ => return vec![],
        },
    };
    vec![one]
}
/// Those a class can say with its name between brackets, for what is read back.
const KNOWN: &[&str] = &["display", "position", "color", "background", "background-color", "background-image", "background-size", "background-position", "background-repeat", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left", "padding-inline", "padding-block", "margin", "margin-top", "margin-right", "margin-bottom", "margin-left", "margin-inline", "margin-block", "width", "height", "min-width", "min-height", "max-width", "max-height", "font", "font-size", "font-family", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-transform", "text-decoration", "text-decoration-line", "text-shadow", "text-overflow", "text-wrap", "white-space", "border", "border-width", "border-style", "border-color", "border-top", "border-right", "border-bottom", "border-left", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-radius", "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius", "box-shadow", "opacity", "filter", "backdrop-filter", "transform", "rotate", "scale", "translate", "mix-blend-mode", "overflow", "flex", "flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "flex-basis", "align-items", "align-self", "align-content", "justify-content", "gap", "row-gap", "column-gap", "grid-template-columns", "grid-template-rows", "grid-column", "grid-row", "order", "top", "right", "bottom", "left", "inset", "z-index", "object-fit", "object-position", "aspect-ratio", "cursor", "visibility", "outline", "transition", "animation", "mask-image", "clip-path"];

/// A class cut in what it is only for and what it says: `md:hover:p-4`.
struct Word<'a> {
    at: Range<usize>,
    only: Vec<&'a str>,
    says: Vec<&'static str>,
    name: &'a str,
}
fn cut(w: &str) -> (Vec<&str>, &str) {
    let (mut out, mut at, mut deep) = (vec![], 0, 0);
    for (i, c) in w.char_indices() {
        match c {
            '[' | '(' => deep += 1,
            ']' | ')' => deep -= 1,
            ':' if deep == 0 => {
                out.push(&w[at..i]);
                at = i + 1
            }
            _ => {}
        }
    }
    (out, &w[at..])
}
/// Whether it holds at this width. Nothing when it depends on something else: the dark, a parent.
fn holds(only: &[&str], wide: f64, state: State) -> Option<bool> {
    let want = match state {
        State::Always => None,
        State::Hover => Some("hover"),
        State::Focus => Some("focus"),
        State::Pressed => Some("active"),
    };
    let mut asked = false;
    for o in only {
        let (max, name) = o.strip_prefix("max-").map_or((false, *o), |n| (true, n));
        let held = name.strip_prefix('[').or(name.strip_prefix("min-[")).and_then(|n| n.strip_suffix("px]")).and_then(|n| n.parse().ok());
        if let Some(step) = STEPS.iter().find(|s| s.0 == name).map(|s| s.1).or(held) {
            if (wide >= step) == max {
                return Some(false);
            }
        } else if matches!(*o, "hover" | "focus" | "focus-visible" | "active") {
            if !want.is_some_and(|w| o.starts_with(w)) {
                return Some(false);
            }
            asked = true
        } else {
            return None;
        }
    }
    Some(asked == want.is_some())
}
/// What goes before a class for it to hold only then.
pub fn lead(size: Size, state: State) -> String {
    let size = match size {
        Size::All => "",
        Size::Tablet => "md:max-lg:",
        Size::Phone => "max-md:",
    };
    let state = match state {
        State::Always => "",
        State::Hover => "hover:",
        State::Focus => "focus-visible:",
        State::Pressed => "active:",
    };
    format!("{size}{state}")
}
/// The class that says this.
pub fn class(name: &str, value: &str) -> String {
    let v = value.trim();
    // `16px` and `1rem` are 4 of its steps.
    let step = || {
        let px = v.strip_suffix("px").and_then(|n| n.parse::<f64>().ok()).or_else(|| v.strip_suffix("rem").and_then(|n| n.parse::<f64>().ok()).map(|n| n * 16.0)).or((v == "0").then_some(0.0))?;
        let n = px / 4.0;
        ((n * 2.0).fract() == 0.0 && n.fract() == 0.0 && (0.0..=12.0).contains(&n) || [14.0, 16.0, 20.0, 24.0, 28.0, 32.0, 36.0, 40.0, 44.0, 48.0, 52.0, 56.0, 60.0, 64.0, 72.0, 80.0, 96.0].contains(&n)).then(|| n.to_string())
    };
    let raw = v.replace('_', "\\_").split_whitespace().collect::<Vec<_>>().join("_");
    let whole = format!("[{name}:{raw}]");
    let plain = !raw.contains(['"', '\'']);
    let single = !v.contains(char::is_whitespace) || v.contains('(');
    if !plain {
        return whole.replace('"', "'");
    }
    let sized = |p: &str| step().map_or_else(|| if single { format!("{p}-[{raw}]") } else { whole.clone() }, |n| format!("{p}-{n}"));
    let color = |p: &str| if v.starts_with("var(") { format!("{p}-[color:{raw}]") } else if v == "transparent" || v == "currentcolor" { format!("{p}-{}", v.replace("currentcolor", "current")) } else { format!("{p}-[{raw}]") };
    let length = |p: &str| if v.starts_with(|c: char| c.is_ascii_digit() || c == '.') { format!("{p}-[{raw}]") } else { format!("{p}-[length:{raw}]") };
    match name {
        "padding" => sized("p"),
        "padding-top" => sized("pt"),
        "padding-right" => sized("pr"),
        "padding-bottom" => sized("pb"),
        "padding-left" => sized("pl"),
        "margin" => sized("m"),
        "margin-top" => sized("mt"),
        "margin-right" => sized("mr"),
        "margin-bottom" => sized("mb"),
        "margin-left" => sized("ml"),
        "gap" => sized("gap"),
        "row-gap" => sized("gap-y"),
        "column-gap" => sized("gap-x"),
        "width" => if v == "100%" { "w-full".into() } else { sized("w") },
        "height" => if v == "100%" { "h-full".into() } else { sized("h") },
        "max-width" => if v == "100%" { "max-w-full".into() } else { format!("max-w-[{raw}]") },
        "font-size" => length("text"),
        "line-height" => format!("leading-[{raw}]"),
        "letter-spacing" => format!("tracking-[{raw}]"),
        "color" => color("text"),
        "background-color" => color("bg"),
        "border-color" if single => color("border"),
        "border-width" if single => length("border"),
        "border-radius" if single => format!("rounded-[{raw}]"),
        "opacity" => format!("opacity-[{raw}]"),
        "font-weight" => match v {
            "300" => "font-light".into(),
            "400" | "normal" => "font-normal".into(),
            "500" => "font-medium".into(),
            "600" => "font-semibold".into(),
            "700" | "bold" => "font-bold".into(),
            "800" => "font-extrabold".into(),
            "900" => "font-black".into(),
            _ => format!("font-[{raw}]"),
        },
        "text-align" if ["left", "center", "right", "justify", "start", "end"].contains(&v) => format!("text-{v}"),
        "display" if ["block", "inline-block", "inline", "flex", "inline-flex", "grid", "inline-grid", "contents"].contains(&v) => v.into(),
        "display" if v == "none" => "hidden".into(),
        "text-transform" if ["uppercase", "lowercase", "capitalize"].contains(&v) => v.into(),
        "font-style" if v == "italic" => v.into(),
        "font-style" if v == "normal" => "not-italic".into(),
        "flex-direction" if v == "row" || v == "column" => format!("flex-{}", v.replace("column", "col")),
        "align-items" if ["flex-start", "flex-end", "center", "stretch", "baseline"].contains(&v) => format!("items-{}", v.trim_start_matches("flex-")),
        "justify-content" if ["flex-start", "flex-end", "center", "space-between", "space-around", "space-evenly"].contains(&v) => format!("justify-{}", v.trim_start_matches("flex-").trim_start_matches("space-")),
        _ => whole,
    }
}
/// The line that comes with each size of letters: what replaces the size keeps it.
fn line(c: &str) -> Option<&'static str> {
    Some(match c.strip_prefix("text-")? {
        "xs" => "1.33",
        "sm" => "1.43",
        "base" => "1.5",
        "lg" => "1.56",
        "xl" => "1.4",
        "2xl" => "1.33",
        "3xl" => "1.2",
        "4xl" => "1.11",
        "5xl" | "6xl" | "7xl" | "8xl" | "9xl" => "1",
        _ => return None,
    })
}
/// Where some of its classes are in the file.
struct Spot {
    at: Range<usize>,
    /// Only for some of the uses: `dark ? "bg-black" : "bg-white"`.
    maybe: bool,
    /// What touches `${` on one side or the other is only a part of a word: `text-${size}`.
    cut: (bool, bool),
}
fn places(f: &File, n: &Node) -> Vec<Spot> {
    let mut out = vec![];
    for a in n.attrs.iter().filter(|a| matches!(a.name.as_str(), "class" | "className" | "class:list")) {
        match &a.value {
            Val::Words(at) => out.push(Spot { at: at.clone(), maybe: false, cut: (false, false) }),
            Val::Code(at) => said(&f.text, at.clone(), false, &mut out),
            Val::Mixed(at) => mixed(&f.text, at.clone(), &mut out),
            Val::None => {}
        }
    }
    out
}
/// `p-4 {big ? 'text-xl' : 'text-sm'}`, as Svelte says it.
fn mixed(text: &str, at: Range<usize>, out: &mut Vec<Spot>) {
    let (mut from, mut cut) = (at.start, false);
    while let Some(open) = text[from..at.end].find('{').map(|i| from + i) {
        out.push(Spot { at: from..open, maybe: false, cut: (cut, true) });
        let end = super::css::closing(&text[..at.end], open).unwrap_or(at.end);
        said(text, open + 1..end.saturating_sub(1).max(open + 1), true, out);
        (from, cut) = (end, true)
    }
    out.push(Spot { at: from..at.end, maybe: false, cut: (cut, false) })
}
/// The words between quotes in some code, but for those it only compares or looks for.
fn said(text: &str, at: Range<usize>, maybe: bool, out: &mut Vec<Spot>) {
    let b = text.as_bytes();
    let mut i = at.start;
    while i < at.end {
        if !matches!(b[i], b'"' | b'\'' | b'`') {
            i += 1;
            continue;
        }
        let (quote, open) = (b[i], i);
        let (before, first) = (text[at.start..open].trim_end(), out.len());
        let asked = before.ends_with(['?', ':', '&', '|']);
        i += 1;
        let (mut from, mut cut) = (i, false);
        while i < at.end && b[i] != quote {
            if quote == b'`' && text[i..].starts_with("${") {
                out.push(Spot { at: from..i, maybe: maybe || asked, cut: (cut, true) });
                let (start, mut deep) = (i + 2, 1);
                i = start;
                while i < at.end && deep > 0 {
                    match b[i] {
                        b'{' => deep += 1,
                        b'}' => deep -= 1,
                        q @ (b'"' | b'\'') => {
                            i += 1;
                            while i < at.end && b[i] != q {
                                i += 1 + (b[i] == b'\\') as usize
                            }
                        }
                        _ => {}
                    }
                    i += 1
                }
                said(text, start..i.saturating_sub(1).max(start), maybe || asked, out);
                (from, cut) = (i, true);
                continue;
            }
            i += 1 + (b[i] == b'\\') as usize
        }
        let end = i.min(at.end);
        out.push(Spot { at: from..end, maybe: maybe || asked, cut: (cut, false) });
        i = end + 1;
        let after = text[i.min(at.end)..at.end].trim_start();
        // `tab === "first"`, `list.includes("a")`, `looks["big"]`.
        let called = before.strip_suffix('(').is_some_and(|x| x.trim_end_matches(|c: char| c.is_alphanumeric() || c == '_').ends_with('.'));
        let held = before.strip_suffix('[').is_some_and(|x| x.ends_with(|c: char| c.is_alphanumeric() || matches!(c, '_' | ')' | ']')));
        if before.ends_with(['=', '<', '>']) || after.starts_with(['=', '!', '<', '>']) || called || held {
            out.truncate(first)
        } else if after.starts_with(':') {
            // `{ "p-4": wide }`
            for s in &mut out[first..] {
                s.maybe = true
            }
        }
    }
}
/// What to write so that an element gets these. Nothing when its classes are not written there. `shown`: the classes it
/// has on the page, each time it is there, when that is known.
pub fn changed(f: &File, n: &Node, word: &str, look: &[(&str, &str)], size: Size, state: State, shown: &[&str]) -> Option<Vec<Splice>> {
    let mut spots = places(f, n);
    if !shown.is_empty() {
        spots.retain(|s| {
            let mut words = f.text[s.at.clone()].split_whitespace().peekable();
            !s.maybe || words.peek().is_none() || { let all: Vec<&str> = words.collect(); shown.iter().any(|c| all.iter().all(|w| c.split_whitespace().any(|x| x == *w))) }
        })
    }
    let mut words: Vec<Word> = vec![];
    for s in &spots {
        let t = &f.text[s.at.clone()];
        for w in t.split_whitespace() {
            let i = w.as_ptr() as usize - t.as_ptr() as usize;
            let at = s.at.start + i;
            if s.cut.0 && i == 0 || s.cut.1 && i + w.len() == t.len() {
                continue;
            }
            let (only, name) = cut(w);
            words.push(Word { at: at..at + w.len(), only, says: says(name.trim_matches('!')), name })
        }
    }
    let mut out: Vec<Splice> = vec![];
    let mut more: Vec<String> = vec![];
    let front = match state {
        State::Always => "",
        State::Hover => "hover:",
        State::Focus => "focus-visible:",
        State::Pressed => "active:",
    };
    for (name, value) in look {
        let win: Vec<Option<usize>> = WIDTHS.iter().map(|w| words.iter().enumerate().filter(|(_, x)| x.says.iter().any(|s| over(s, name)) && holds(&x.only, *w, state) == Some(true)).max_by_key(|(_, x)| {
            // The widest step wins, then the finest property.
            let step = x.only.iter().map(|o| STEPS.iter().position(|s| s.0 == o.trim_start_matches("max-")).map_or(0, |i| if o.starts_with("max-") { 10 - i } else { i + 1 })).sum::<usize>();
            (step, x.says.contains(name), x.says.len() < 3)
        }).map(|(i, _)| i)).collect();
        let d = match size {
            Size::Phone => [true, false, false],
            Size::Tablet => [false, true, false],
            Size::All => [win[0] == win[2], win[1] == win[2], true],
        };
        let at = d.iter().rposition(|x| *x).unwrap_or(2);
        let old = win[at].map(|i| &words[i]);
        let reach = (0..3).filter(|i| win[*i] == win[at]).all(|i| d[i]);
        let exact = old.is_some_and(|w| w.says == [*name] || *name == "font-size" && w.says.first() == Some(name));
        let mut new = class(name, value);
        if let Some(w) = old.filter(|_| reach && exact) {
            let lead: String = w.only.iter().map(|o| format!("{o}:")).collect();
            let gone = value.is_empty();
            if *name == "font-size" && !gone
                && let Some(l) = line(w.name).filter(|_| !words.iter().any(|x| x.says == ["line-height"] && x.only == w.only) && !look.iter().any(|l| l.0 == "line-height")) {
                    new += &format!(" {lead}leading-[{l}]")
                }
            if gone {
                let end = w.at.end + f.text[w.at.end..].starts_with(' ') as usize;
                out.push((w.at.start..end, String::new()))
            } else {
                out.push((w.at.clone(), format!("{lead}{new}")))
            }
            // Finer ones would still win over it.
            for x in words.iter().filter(|x| x.only == w.only && x.at != w.at && x.says.iter().all(|s| over(name, s) && *s != *name && s.starts_with(name))).filter(|x| !x.says.is_empty()) {
                let end = x.at.end + f.text[x.at.end..].starts_with(' ') as usize;
                out.push((x.at.start..end, String::new()))
            }
            continue;
        }
        if value.is_empty() {
            continue;
        }
        let lead = match d {
            [true, true, true] => String::new(),
            [false, true, true] => "md:".into(),
            [false, false, true] => "lg:".into(),
            [true, false, false] => "max-md:".into(),
            [true, true, false] => "max-lg:".into(),
            _ => "md:max-lg:".into(),
        };
        more.push(format!("{lead}{front}{new}"))
    }
    if !more.is_empty() {
        let all = more.join(" ");
        // Where it is always said, rather than for some uses; not in the middle of a word.
        let good = |s: &&Spot| !s.cut.1 || f.text[s.at.clone()].ends_with(char::is_whitespace);
        out.push(match spots.iter().filter(good).find(|s| !s.maybe).or(spots.iter().filter(good).find(|s| !f.text[s.at.clone()].trim().is_empty())) {
            Some(s) => {
                let t = f.text[s.at.clone()].trim_end();
                let end = s.at.start + t.len();
                (end..end, if t.is_empty() && !s.cut.0 { if s.at.is_empty() || f.text[s.at.clone()].starts_with(' ') { all } else { format!("{all} ") } } else { format!(" {all}") })
            }
            None => classed(f, n, Class { name: &all, code: false, word }),
        })
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::code::files::spliced;

    fn after(class: &str, look: &[(&str, &str)], size: Size, state: State) -> String {
        let f = File::read("a.astro", format!("<p class=\"{class}\">a</p>")).unwrap();
        let t = spliced(&f.text, changed(&f, &f.code.all[1], "class", look, size, state, &[]).unwrap()).unwrap();
        t.split('"').nth(1).unwrap().into()
    }
    #[test]
    fn a_class_takes_the_place_of_the_one_that_said_the_same() {
        let (all, now) = (Size::All, State::Always);
        for (was, name, value, size, state, new) in [
            ("p-4 text-red-500 font-bold", "color", "#111", all, now, "p-4 text-[#111] font-bold"),
            ("p-4 pt-2", "padding", "24px", all, now, "p-6 "),
            ("p-4", "padding-top", "13px", all, now, "p-4 pt-[13px]"),
            ("px-4", "padding-left", "0", all, now, "px-4 pl-0"),
            ("text-2xl lg:text-5xl", "font-size", "60px", all, now, "text-2xl lg:text-[60px] lg:leading-[1]"),
            ("text-2xl lg:text-5xl", "font-size", "20px", Size::Phone, now, "text-2xl lg:text-5xl max-md:text-[20px]"),
            ("text-2xl md:text-5xl", "font-size", "20px", Size::Phone, now, "text-[20px] leading-[1.33] md:text-5xl"),
            ("bg-blue-500 hover:bg-blue-700", "background-color", "var(--a)", all, State::Hover, "bg-blue-500 hover:bg-[color:var(--a)]"),
            ("bg-blue-500", "background-color", "red", all, State::Hover, "bg-blue-500 hover:bg-[red]"),
            ("rounded-lg border border-gray-200", "border-color", "red", all, now, "rounded-lg border border-[red]"),
            ("rounded-lg", "border-radius", "", all, now, ""),
            ("", "transform", "rotate(2deg) scale(1.1)", all, now, "[transform:rotate(2deg)_scale(1.1)]"),
            ("dark:text-white", "color", "red", all, now, "dark:text-white text-[red]"),
            ("a", "font-family", "\"My Font\", serif", all, now, "a [font-family:'My_Font',_serif]"),
        ] {
            assert_eq!(after(was, &[(name, value)], size, state), new, "{was} {name}")
        }
    }
    #[test]
    fn classes_said_by_code_are_found() {
        for (was, new, shown) in [
            ("<p className={cn('p-4 flex', x)}>a</p>", "<p className={cn('p-8 flex', x)}>a</p>", ""),
            ("<p className={x}>a</p>", "<p className={[x, 'p-8'].filter(Boolean).join(' ')}>a</p>", ""),
            ("<p id=\"a\">a</p>", "<p className=\"p-8\" id=\"a\">a</p>", ""),
            // The one of the two that is on the page.
            ("<p className={cn('flex', x ? 'p-1 a' : 'p-2 b')}>a</p>", "<p className={cn('flex', x ? 'p-1 a' : 'p-8 b')}>a</p>", "flex p-2 b"),
            ("<p className={cn('flex', x && 'p-1')}>a</p>", "<p className={cn('flex p-8', x && 'p-1')}>a</p>", "flex"),
            ("<p className={cn('flex', { 'p-1': x })}>a</p>", "<p className={cn('flex', { 'p-8': x })}>a</p>", "flex p-1"),
            // What is only compared is no class.
            ("<p className={x === 'a' ? 'p-1' : 'p-2'}>a</p>", "<p className={x === 'a' ? 'p-8' : 'p-2'}>a</p>", "p-1"),
            ("<p className={cn(x.includes('a') && 'b', looks['c'], 'd')}>a</p>", "<p className={cn(x.includes('a') && 'b', looks['c'], 'd p-8')}>a</p>", ""),
            // Nor what is a part of one.
            ("<p className={`flex p-${x} ${y ? \"p-1\" : \"p-2\"} b`}>a</p>", "<p className={`flex p-${x} ${y ? \"p-1\" : \"p-8\"} b`}>a</p>", "flex p-2 b"),
            ("<p className={`flex-${x} b`}>a</p>", "<p className={`flex-${x} b p-8`}>a</p>", ""),
            ("<p className={`${x}`}>a</p>", "<p className={`${x} p-8`}>a</p>", ""),
        ] {
            let f = File::read("a.tsx", format!("export default () => {was}")).unwrap();
            let shown: Vec<&str> = [shown].into_iter().filter(|s| !s.is_empty()).collect();
            let t = spliced(&f.text, changed(&f, &f.code.all[1], f.word(), &[("padding", "32px")], Size::All, State::Always, &shown).unwrap()).unwrap();
            assert_eq!(t, format!("export default () => {new}"))
        }
    }
}
