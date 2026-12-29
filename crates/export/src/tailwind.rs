// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! CSS as Tailwind utilities, those Tailwind 3 and 4 read the same way. A value with no name of its own goes
//! in square brackets, a property with none is written whole: `[transform-origin:0_0]`.
use crate::Root;
use crate::look::{Look, Paper, SIDES, fours, title};
use crate::sheet::{self, Decl, Item};
use kalka_doc::{Id, name};
use kalka_style::value::{list, number, show, words};

/// A utility, and the CSS it stands for.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Utility {
    pub name: String,
    pub css: Vec<Decl>,
}

/// What a page made with Tailwind starts from, as far as it changes what is drawn.
pub(crate) const PREFLIGHT: &str = "@layer base {
  *, *::before, *::after {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    border: 0 solid;
  }
  html {
    line-height: 1.5;
  }
  body {
    font-family: Inter, system-ui, sans-serif;
  }
  h1, h2, h3, h4, h5, h6 {
    font-size: inherit;
    font-weight: inherit;
  }
  a {
    color: inherit;
    text-decoration: inherit;
  }
  ol, ul, menu {
    list-style: none;
  }
  img, svg, video, canvas, audio, iframe, embed, object {
    display: block;
    vertical-align: middle;
  }
  img, video {
    max-width: 100%;
    height: auto;
  }
  button, input, select, optgroup, textarea {
    font: inherit;
    letter-spacing: inherit;
    color: inherit;
    border-radius: 0;
    background-color: transparent;
  }
  [hidden] {
    display: none !important;
  }
}
";

/// The classes of an element: those the document has no rule for, then the utilities of its look. `plain` is
/// for code that goes where the document's sheet is not: variables are written as what they are worth, and
/// what the sheet says of `:hover` or of a narrow screen becomes `hover:` and `max-[600px]:`.
pub(crate) fn utilities_of(p: &Paper, id: Id, roots: &[Root], plain: bool) -> Vec<Utility> {
    let d = p.doc;
    let class = d.attr(id, name::CLASS);
    let mut out: Vec<Utility> = class.split_ascii_whitespace().filter(|c| !p.knows_class(c)).map(|c| Utility { name: c.into(), css: vec![] }).collect();
    let root = roots.iter().find(|r| r.id == id);
    let mut look = match root {
        Some(r) => p.root_look(r),
        None => p.look(id),
    };
    if let Some(r) = root {
        crate::html::place_among(roots, r, &mut look)
    }
    let plainly = |mut l: Look| {
        if plain {
            l.0.retain(|d| !d.0.starts_with("--"));
            l.0.iter_mut().filter(|d| d.1.contains("var(")).for_each(|d| d.1 = p.worth(id, &d.1).into_owned())
        }
        l
    };
    look = plainly(look);
    // Tailwind takes from titles the size and the weight the canvas gives them.
    if let Some((size, weight)) = title(d.node(id).tag()) {
        for (n, v) in [("font-size", size), ("font-weight", weight)] {
            if !look.has(n) && !look.has("font") {
                look.put(n, v)
            }
        }
    }
    // A button's label would be in the middle, where the canvas has it as the text around it.
    if d.node(id).tag() == "button" && !look.has("text-align") {
        look.put("text-align", p.inherited(id, "text-align", "start"))
    }
    // It makes boxes of drawings, which are words of a line everywhere else.
    if !look.has("display") && matches!(d.node(id).tag(), "svg" | "canvas" | "audio" | "iframe" | "embed" | "object") {
        look.put("display", "inline");
        if !look.has("vertical-align") {
            look.put("vertical-align", "baseline")
        }
    }
    // The canvas draws a control without the arrow or the tick of the computer.
    if !look.has("appearance") && matches!(d.node(id).tag(), "select" | "input") {
        look.put("appearance", "none")
    }
    if d.node(id).tag() == "dialog" && !look.0.iter().any(|d| d.0.starts_with("margin")) {
        look.put("margin", "auto")
    }
    // And an image as high as its shape asks, where its attributes give a height.
    if matches!(d.node(id).tag(), "img" | "video") {
        for n in ["width", "height"] {
            if let Ok(v) = d.node(id).attrs().iter().find(|a| a.name.text() == n).map_or("", |a| &a.value).parse::<f32>()
                && !look.has(n)
            {
                look.put(n, kalka_style::value::to_px(v))
            }
        }
    }
    // And the lines of the page 1.5 apart, where the canvas has the font's own.
    if root.is_some() && !look.has("line-height") && !look.has("font") {
        look.put("line-height", "normal")
    }
    out.extend(utilities(look));
    if plain && !class.is_empty() {
        variants(&p.sheet, class, "", &mut |before, css| {
            out.extend(utilities(plainly(Look::of(css))).into_iter().map(|u| Utility { name: format!("{before}{}", u.name), css: u.css }))
        })
    }
    out
}

/// What simple rules say of a class in a state or on some screens, under the prefix Tailwind has for it.
fn variants(all: &[Item], class: &str, screen: &str, f: &mut dyn FnMut(&str, &str)) {
    for i in all {
        match i {
            Item::Rule { selector, body } if !body.contains('{') => {
                for s in list(selector) {
                    let [one] = &sheet::compounds(s)[..] else { continue };
                    if !one.only_class().is_some_and(|c| class.split_ascii_whitespace().any(|k| k == c)) {
                        continue;
                    }
                    let state = match &one.pseudo[..] {
                        [] if !screen.is_empty() => "",
                        [p] => match p.as_str() {
                            ":hover" => "hover:",
                            ":focus" => "focus:",
                            ":focus-visible" => "focus-visible:",
                            ":focus-within" => "focus-within:",
                            ":active" => "active:",
                            ":disabled" => "disabled:",
                            ":checked" => "checked:",
                            ":first-child" => "first:",
                            ":last-child" => "last:",
                            "::before" | ":before" => "before:",
                            "::after" | ":after" => "after:",
                            "::placeholder" => "placeholder:",
                            _ => continue,
                        },
                        _ => continue,
                    };
                    f(&format!("{screen}{state}"), body)
                }
            }
            Item::Group { head, items } if screen.is_empty() => {
                let asks: String = head.trim_start_matches("@media").split_whitespace().collect();
                let screen = match asks.strip_prefix('(').and_then(|a| a.strip_suffix(')')).and_then(|a| a.split_once(':')) {
                    Some(("min-width", w)) if number(w).is_some() => format!("min-[{w}]:"),
                    Some(("max-width", w)) if number(w).is_some() => format!("max-[{w}]:"),
                    Some(("prefers-color-scheme", "dark")) => "dark:".into(),
                    _ => continue,
                };
                variants(items, class, &screen, f)
            }
            _ => {}
        }
    }
}

/// The utilities that draw a look, in its order; sides that agree share one.
pub(crate) fn utilities(mut look: Look) -> Vec<Utility> {
    look.no_empty_ground();
    let sized = look.has("line-height");
    let mut out = vec![];
    while let Some(first) = look.0.first().map(|d| d.0.clone()) {
        if let Some((whole, names)) = fours().into_iter().find(|(_, names)| names.contains(&first)) {
            sides(whole, &names, &mut look, &mut out)
        } else if SIDES.contains(&first.as_str()) {
            let names = SIDES.map(String::from);
            let v = names.each_ref().map(|n| look.take(n));
            if v.iter().all(|x| *x == v[0]) {
                push(&mut out, spaced("inset", &v[0]), &names, &v[0])
            } else {
                for (n, v) in names.iter().zip(&v).filter(|x| !x.1.is_empty()) {
                    push(&mut out, spaced(n, v), std::slice::from_ref(n), v)
                }
            }
        } else if let Some((a, b, both, x, y)) = [("row-gap", "column-gap", "gap", "gap-y", "gap-x"), ("overflow-x", "overflow-y", "overflow", "overflow-x", "overflow-y")].into_iter().find(|p| p.0 == first || p.1 == first) {
            let v = [look.take(a), look.take(b)];
            let named = |p: &str, v: &str| if both == "gap" { spaced(p, v) } else { format!("{p}-{v}") };
            if v[0] == v[1] {
                push(&mut out, named(both, &v[0]), &[a.into(), b.into()], &v[0])
            } else {
                for (n, p, v) in [(a, x, &v[0]), (b, y, &v[1])].into_iter().filter(|x| !x.2.is_empty()) {
                    push(&mut out, named(p, v), &[n.into()], v)
                }
            }
        } else {
            let v = look.take(&first);
            push(&mut out, utility(&first, &v, sized), &[first], &v)
        }
    }
    out
}
fn push(out: &mut Vec<Utility>, name: String, names: &[String], v: &str) {
    out.push(Utility { name, css: names.iter().map(|n| (n.clone(), v.to_string())).collect() })
}

/// Four sides or corners: one utility for all, for an axis of space, or for each.
fn sides(whole: &str, names: &[String; 4], look: &mut Look, out: &mut Vec<Utility>) {
    let v = names.each_ref().map(|n| look.take(n));
    let same = v.iter().all(|x| *x == v[0]);
    let zero = |v: &str| matches!(v, "0" | "0px");
    // What Tailwind's base has already is not said.
    let named = |side: &str, v: &str| -> Option<String> {
        let dash = |p: &str| if side.is_empty() { p.to_string() } else { format!("{p}-{side}") };
        Some(match whole {
            "padding" => spaced(&format!("p{side}"), v),
            "margin" => spaced(&format!("m{side}"), v),
            "border-radius" => radius(&dash("rounded"), v),
            "border-width" if zero(v) => return None,
            "border-width" => width(&dash("border"), v),
            "border-color" if v.eq_ignore_ascii_case("currentcolor") => return None,
            "border-color" => format!("{}-{}", dash("border"), color(v)),
            _ if matches!(v, "solid" | "none") => return None,
            _ if side.is_empty() && matches!(v, "dashed" | "dotted" | "double" | "hidden") => format!("border-{v}"),
            _ => return Some(String::new()),
        })
    };
    let mut say = |side: &str, which: &[usize]| {
        let v = &v[which[0]];
        if v.is_empty() {
            return;
        }
        let names: Vec<String> = which.iter().map(|i| names[*i].clone()).collect();
        match named(side, v) {
            Some(n) if n.is_empty() => push(out, whole_name(&names[0], v), &names, v),
            Some(n) => push(out, n, &names, v),
            None => {}
        }
    };
    if same {
        return say("", &[0, 1, 2, 3]);
    }
    if matches!(whole, "padding" | "margin") {
        if v[1] == v[3] { say("x", &[1, 3]) } else {
            say("r", &[1]);
            say("l", &[3])
        }
        if v[0] == v[2] { say("y", &[0, 2]) } else {
            say("t", &[0]);
            say("b", &[2])
        }
        return;
    }
    let short = if whole == "border-radius" { ["tl", "tr", "br", "bl"] } else { ["t", "r", "b", "l"] };
    (0..4).for_each(|i| say(short[i], &[i]))
}

/// A value as it goes in square brackets, where a space is `_`. Addresses keep their underscores.
pub(crate) fn bracketed(v: &str) -> String {
    let v = if v.contains('\'') { v.replace('"', "%22") } else { v.replace('"', "'") };
    let plain = |s: &str| s.replace('_', "\\_").replace(' ', "_");
    let mut out = String::new();
    let mut rest = v.as_str();
    while let Some(i) = rest.find("url(") {
        let end = rest[i..].find(')').map_or(rest.len(), |e| i + e + 1);
        out.push_str(&plain(&rest[..i]));
        out.push_str(&rest[i..end].replace(' ', "%20"));
        rest = &rest[end..]
    }
    out + &plain(rest)
}
fn whole_name(name: &str, v: &str) -> String {
    format!("[{name}:{}]", bracketed(v))
}
/// Without the spaces after commas, which say nothing.
fn tight(v: &str) -> String {
    bracketed(&v.replace(", ", ","))
}

fn pixels(v: &str) -> Option<f32> {
    match number(v)? {
        (n, "px") => Some(n),
        (0.0, "") => Some(0.0),
        _ => None,
    }
}

/// The steps of space every version of Tailwind has, each four pixels.
const STEPS: [f32; 34] = [
    0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 12.0, 14.0, 16.0, 20.0, 24.0, 28.0, 32.0, 36.0, 40.0, 44.0, 48.0, 52.0, 56.0, 60.0, 64.0, 72.0, 80.0, 96.0,
];

/// A length after a prefix: `p-4`, `w-full`, `-top-2`, `gap-[13px]`.
fn spaced(prefix: &str, v: &str) -> String {
    if v == "auto" {
        return format!("{prefix}-auto");
    }
    // Paddings, margins and gaps have no `full`.
    if v == "100%" && !matches!(prefix.trim_start_matches(['p', 'm']), "" | "x" | "y" | "t" | "r" | "b" | "l") && !prefix.starts_with("gap") {
        return format!("{prefix}-full");
    }
    if let Some(n) = pixels(v) {
        let minus = if n < 0.0 { "-" } else { "" };
        if n.abs() == 1.0 {
            return format!("{minus}{prefix}-px");
        }
        if STEPS.contains(&(n.abs() / 4.0)) {
            return format!("{minus}{prefix}-{}", show(n.abs() / 4.0, 1));
        }
    }
    format!("{prefix}-[{}]", bracketed(v))
}
fn width(prefix: &str, v: &str) -> String {
    match v {
        "1px" => prefix.into(),
        "2px" | "4px" | "8px" => format!("{prefix}-{}", &v[..1]),
        _ if v.contains("var(") => format!("{prefix}-[length:{}]", bracketed(v)),
        _ => format!("{prefix}-[{}]", bracketed(v)),
    }
}
fn radius(prefix: &str, v: &str) -> String {
    // 4px and below changed names between versions 3 and 4.
    let n = match v {
        "0" | "0px" => "none",
        "6px" => "md",
        "8px" => "lg",
        "12px" => "xl",
        "16px" => "2xl",
        "24px" => "3xl",
        "9999px" => "full",
        _ => return format!("{prefix}-[{}]", bracketed(v)),
    };
    format!("{prefix}-{n}")
}
fn color(v: &str) -> String {
    match v.to_ascii_lowercase().as_str() {
        "#fff" | "#ffffff" | "white" => "white".into(),
        "#000" | "#000000" | "black" => "black".into(),
        "currentcolor" => "current".into(),
        c @ ("transparent" | "inherit") => c.into(),
        _ if v.starts_with("var(") => format!("[color:{}]", tight(v)),
        _ => format!("[{}]", tight(v)),
    }
}

/// `(property, prefix, the values that go after it as they are)`.
const AS_IS: &[(&str, &str, &str)] = &[
    ("display", "", "block inline-block inline flex inline-flex grid inline-grid contents table flow-root list-item"),
    ("position", "", "static relative absolute fixed sticky"),
    ("flex-wrap", "flex-", "wrap nowrap wrap-reverse"),
    ("z-index", "z-", "0 10 20 30 40 50 auto"),
    ("order", "order-", "1 2 3 4 5 6 7 8 9 10 11 12"),
    ("background-size", "bg-", "cover contain auto"),
    ("background-position", "bg-", "center top bottom left right"),
    ("background-repeat", "bg-", "no-repeat repeat repeat-x repeat-y"),
    ("font-style", "", "italic"),
    ("text-align", "text-", "left center right justify start end"),
    ("text-transform", "", "uppercase lowercase capitalize"),
    ("text-decoration-line", "", "underline line-through overline"),
    ("text-overflow", "text-", "ellipsis clip"),
    ("text-wrap", "text-", "wrap nowrap balance pretty"),
    ("appearance", "appearance-", "none auto"),
    ("vertical-align", "align-", "baseline top middle bottom text-top text-bottom sub super"),
    ("white-space", "whitespace-", "normal nowrap pre pre-line pre-wrap break-spaces"),
    ("object-fit", "object-", "contain cover fill none scale-down"),
    ("cursor", "cursor-", "auto default pointer wait text move help not-allowed none grab grabbing"),
    ("pointer-events", "pointer-events-", "none auto"),
    ("user-select", "select-", "none text all auto"),
    ("visibility", "", "visible"),
    ("mix-blend-mode", "mix-blend-", "normal multiply screen overlay darken lighten color-dodge color-burn hard-light soft-light difference exclusion hue saturation color luminosity"),
];
/// `(property, value, utility)`.
const NAMED: &[(&str, &str, &str)] = &[
    ("display", "none", "hidden"),
    ("visibility", "hidden", "invisible"),
    ("font-style", "normal", "not-italic"),
    ("text-transform", "none", "normal-case"),
    ("text-decoration-line", "none", "no-underline"),
    ("box-sizing", "border-box", "box-border"),
    ("box-sizing", "content-box", "box-content"),
    ("box-shadow", "none", "shadow-none"),
    ("background-image", "none", "bg-none"),
    ("aspect-ratio", "1", "aspect-square"),
    ("aspect-ratio", "1 / 1", "aspect-square"),
    ("flex-direction", "column", "flex-col"),
    ("flex-direction", "column-reverse", "flex-col-reverse"),
    ("flex-direction", "row", "flex-row"),
    ("flex-direction", "row-reverse", "flex-row-reverse"),
    ("flex", "1", "flex-1"),
    ("flex", "1 1 0%", "flex-1"),
    ("flex", "1 1 0", "flex-1"),
    ("flex", "auto", "flex-auto"),
    ("flex", "1 1 auto", "flex-auto"),
    ("flex", "none", "flex-none"),
    ("flex", "0 0 auto", "flex-none"),
    ("flex-grow", "1", "grow"),
    ("flex-grow", "0", "grow-0"),
    ("flex-shrink", "1", "shrink"),
    ("flex-shrink", "0", "shrink-0"),
    ("font-weight", "100", "font-thin"),
    ("font-weight", "200", "font-extralight"),
    ("font-weight", "300", "font-light"),
    ("font-weight", "400", "font-normal"),
    ("font-weight", "normal", "font-normal"),
    ("font-weight", "500", "font-medium"),
    ("font-weight", "600", "font-semibold"),
    ("font-weight", "700", "font-bold"),
    ("font-weight", "bold", "font-bold"),
    ("font-weight", "800", "font-extrabold"),
    ("font-weight", "900", "font-black"),
    ("line-height", "1", "leading-none"),
];
const TEXT_SIZES: [(f32, &str); 13] =
    [(12.0, "xs"), (14.0, "sm"), (16.0, "base"), (18.0, "lg"), (20.0, "xl"), (24.0, "2xl"), (30.0, "3xl"), (36.0, "4xl"), (48.0, "5xl"), (60.0, "6xl"), (72.0, "7xl"), (96.0, "8xl"), (128.0, "9xl")];

fn placed(v: &str) -> Option<&str> {
    Some(match v {
        "flex-start" => "start",
        "flex-end" => "end",
        "space-between" => "between",
        "space-around" => "around",
        "space-evenly" => "evenly",
        "center" | "stretch" | "baseline" | "normal" | "auto" => v,
        _ => return None,
    })
}
fn small_number(v: &str) -> bool {
    !v.is_empty() && v.len() < 3 && v.bytes().all(|c| c.is_ascii_digit())
}

/// The utility of one declaration. `sized` says that the element sets its own line height, without which
/// `text-sm` would bring one.
fn utility(name: &str, v: &str, sized: bool) -> String {
    if matches!(v, "inherit" | "initial" | "unset" | "revert") {
        return whole_name(name, v);
    }
    if let Some(n) = NAMED.iter().find(|n| n.0 == name && n.1 == v) {
        return n.2.into();
    }
    if let Some(n) = AS_IS.iter().find(|n| n.0 == name && n.2.split(' ').any(|w| w == v)) {
        return format!("{}{v}", n.1);
    }
    let var = v.contains("var(");
    let bare = |prefix: &str| format!("{prefix}-[{}]", bracketed(v));
    // A variable alone does not say what kind of value it is.
    let kind = |prefix: &str, kind: &str| if var { format!("{prefix}-[{kind}:{}]", bracketed(v)) } else { bare(prefix) };
    match name {
        "width" => size("w", v, "100vw"),
        "height" => size("h", v, "100vh"),
        "min-width" => size("min-w", v, ""),
        "min-height" => size("min-h", v, "100vh"),
        "max-width" => size("max-w", v, ""),
        "max-height" => size("max-h", v, "100vh"),
        "flex" => bare("flex"),
        "flex-grow" => bare("grow"),
        "flex-shrink" => bare("shrink"),
        "flex-basis" => spaced("basis", v),
        "justify-content" if placed(v).is_some() => format!("justify-{}", placed(v).unwrap_or(v)),
        "align-content" if placed(v).is_some() => format!("content-{}", placed(v).unwrap_or(v)),
        "align-items" if placed(v).is_some_and(|p| p != "normal") => format!("items-{}", placed(v).unwrap_or(v)),
        "align-self" if placed(v).is_some_and(|p| p != "normal") => format!("self-{}", placed(v).unwrap_or(v)),
        "z-index" => bare("z"),
        "opacity" => match number(v) {
            Some((n, unit @ ("" | "%"))) => {
                let n = if unit == "%" { n } else { n * 100.0 };
                let step = (n / 5.0).round() * 5.0;
                if (n - step).abs() < 0.001 && (0.0..=100.0).contains(&step) { format!("opacity-{}", show(step, 0)) } else { bare("opacity") }
            }
            _ => bare("opacity"),
        },
        "background-color" => format!("bg-{}", color(v)),
        "background-image" if v.starts_with("var(") => format!("bg-[image:{}]", bracketed(v)),
        "background-image" => format!("bg-[{}]", tight(v)),
        "color" => format!("text-{}", color(v)),
        "font-size" => match TEXT_SIZES.iter().find(|t| sized && Some(t.0) == pixels(v)) {
            Some(t) => format!("text-{}", t.1),
            None => kind("text", "length"),
        },
        "font-weight" => kind("font", "number"),
        "font-family" => kind("font", "family-name"),
        "line-height" if pixels(v).is_some_and(|n| (12.0..=40.0).contains(&n)) => spaced("leading", v),
        "line-height" => bare("leading"),
        "letter-spacing" => bare("tracking"),
        "box-shadow" => format!("shadow-[{}]", tight(v)),
        "aspect-ratio" => format!("aspect-[{}]", v.replace(' ', "")),
        "grid-template-columns" => tracks("grid-cols", v),
        "grid-template-rows" => tracks("grid-rows", v),
        "grid-column" => span("col", v),
        "grid-row" => span("row", v),
        _ => whole_name(name, v),
    }
}
fn size(prefix: &str, v: &str, screen: &str) -> String {
    match v {
        "none" => format!("{prefix}-none"),
        "min-content" | "max-content" | "fit-content" => format!("{prefix}-{}", v.trim_end_matches("-content")),
        "50%" if prefix.len() == 1 => format!("{prefix}-1/2"),
        _ if v == screen => format!("{prefix}-screen"),
        _ => spaced(prefix, v),
    }
}
/// `repeat(3, minmax(0, 1fr))` as `grid-cols-3`.
fn tracks(prefix: &str, v: &str) -> String {
    let t: String = v.split_whitespace().collect();
    match t.strip_prefix("repeat(").and_then(|t| t.strip_suffix(",minmax(0,1fr))")) {
        Some(n) if small_number(n) && n.parse::<u8>().is_ok_and(|n| n <= 12) => format!("{prefix}-{n}"),
        _ if t == "none" => format!("{prefix}-none"),
        _ => format!("{prefix}-[{}]", tight(v)),
    }
}
fn span(prefix: &str, v: &str) -> String {
    match words(v).collect::<Vec<_>>()[..] {
        ["1", "/", "-1"] => format!("{prefix}-span-full"),
        ["span", n] if small_number(n) => format!("{prefix}-span-{n}"),
        ["span", n, "/", "span", m] if n == m && small_number(n) => format!("{prefix}-span-{n}"),
        _ => format!("{prefix}-[{}]", bracketed(v)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(css: &str) -> String {
        utilities(Look::of(css)).into_iter().map(|u| u.name).collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn values_with_a_name_have_it() {
        for (css, want) in [
            ("padding: 16px 24px; margin-left: -8px", "px-6 py-4 -ml-2"),
            ("width: 100%; height: 13px; max-width: 50%", "w-full h-[13px] max-w-[50%]"),
            ("border: 1px solid #fff; border-radius: 8px 8px 0 0", "border border-white rounded-tl-lg rounded-tr-lg rounded-br-none rounded-bl-none"),
            ("border-bottom: 2px dashed red", "border-b-2 [border-bottom-style:dashed] border-b-[red]"),
            ("font-size: 14px", "text-[14px]"),
            ("font-size: 14px; line-height: 20px; font-weight: 600", "text-sm leading-5 font-semibold"),
            ("inset: 0; overflow: hidden; gap: 8px 4px", "inset-0 overflow-hidden gap-y-2 gap-x-1"),
            ("background: url('a_b.png') no-repeat; color: var(--ink)", "[background:url('a_b.png')_no-repeat] text-[color:var(--ink)]"),
            ("box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1); opacity: 0.55; opacity: .333", "shadow-[0_1px_2px_rgba(0,0,0,0.1)] opacity-[.333]"),
            ("grid-template-columns: repeat(3, minmax(0, 1fr)); grid-column: span 2 / span 2", "grid-cols-3 col-span-2"),
            ("transform-origin: 0 0; justify-content: space-between; align-items: normal", "[transform-origin:0_0] justify-between [align-items:normal]"),
        ] {
            assert_eq!(names(css), want, "{css}")
        }
    }
}
