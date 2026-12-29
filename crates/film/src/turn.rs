// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The `transition` of a written page: how long a layer takes from one look to the next.
//!
//! The engine draws a page as it is once at rest and has no use for the property. Its text is copied into
//! properties of our own, which the engine cascades as it does any other, variables included.

/// How a layer goes from one look to the next.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Turn {
    pub wait: f32,
    pub seconds: f32,
    pub curve: [f32; 4],
    /// Its place and its size go along, not only its colours.
    pub moves: bool,
}

/// The shorthand, then each of its parts.
pub(crate) const NAMES: [&str; 5] = ["--kalka-turn", "--kalka-turn-property", "--kalka-turn-duration", "--kalka-turn-delay", "--kalka-turn-timing-function"];
/// They are of one layer, not of those in it.
pub(crate) fn rules() -> String {
    NAMES.map(|n| format!("@property {n}{{syntax:\"*\";inherits:false}}")).concat()
}

/// A stylesheet with its transitions under our names too.
pub(crate) fn named(css: &str) -> String {
    copy(css, |_| true)
}
/// The same for a page: its `<style>` and what its elements say for themselves, not its words.
pub(crate) fn named_page(html: &str) -> String {
    copy(html, |at| {
        let tag = html[..at].rfind('<').map_or("", |i| &html[i..at]);
        tag.starts_with("<style") || !tag.is_empty() && !tag.contains('>')
    })
}
fn copy(css: &str, is_css: impl Fn(usize) -> bool) -> String {
    let mut out = String::with_capacity(css.len());
    let mut done = 0;
    for (at, word) in css.match_indices("transition") {
        // The beginning of a declaration.
        if at < done || !css[..at].trim_end().chars().next_back().is_none_or(|c| matches!(c, '{' | ';' | '}' | '"' | '\'' | '/')) || !is_css(at) {
            continue;
        }
        let rest = &css[at + word.len()..];
        let Some(colon) = rest.find(':') else { break };
        let part = rest[..colon].trim_end();
        let Some(name) = NAMES.iter().find(|n| n[NAMES[0].len()..] == *part) else { continue };
        let value = &rest[colon + 1..];
        let value = &value[..value.find([';', '}', '"', '\'']).unwrap_or(value.len())];
        let end = at + word.len() + colon + 1 + value.len();
        let (plain, weight) = value.trim().strip_suffix("!important").map_or((value.trim(), ""), |v| (v.trim_end(), "!important"));
        out.push_str(&css[done..end]);
        out.push_str(&format!(";{name}:{plain}{weight}"));
        // The shorthand has a say in all of them.
        if part.is_empty() {
            NAMES[1..].iter().for_each(|n| out.push_str(&format!(";{n}:initial{weight}")))
        }
        done = end
    }
    out + &css[done..]
}

/// Cuts at a sign, but not inside brackets.
fn cut(s: &str, at: impl Fn(char) -> bool) -> Vec<&str> {
    let (mut out, mut deep, mut from) = (vec![], 0, 0);
    for (i, c) in s.char_indices() {
        match c {
            '(' => deep += 1,
            ')' => deep -= 1,
            _ if deep == 0 && at(c) => {
                out.push(s[from..i].trim());
                from = i + c.len_utf8()
            }
            _ => {}
        }
    }
    out.push(s[from..].trim());
    out.retain(|s| !s.is_empty());
    out
}
fn time(s: &str) -> Option<f32> {
    let v: f32 = match s.strip_suffix("ms") {
        Some(n) => n.parse::<f32>().ok()? / 1000.0,
        None => s.strip_suffix('s')?.parse().ok()?,
    };
    v.is_finite().then(|| v.clamp(-10.0, 10.0))
}
fn curve(s: &str) -> Option<[f32; 4]> {
    Some(match s {
        "ease" => [0.25, 0.1, 0.25, 1.0],
        "linear" => [0.0, 0.0, 1.0, 1.0],
        "ease-in" => [0.42, 0.0, 1.0, 1.0],
        "ease-out" => [0.0, 0.0, 0.58, 1.0],
        "ease-in-out" => [0.42, 0.0, 0.58, 1.0],
        _ => match s.strip_prefix("cubic-bezier(").and_then(|s| s.strip_suffix(')')) {
            Some(v) => {
                let n: Vec<f32> = v.split(',').filter_map(|n| n.trim().parse().ok()).filter(|n: &f32| n.is_finite()).collect();
                let [a, b, c, d] = n.try_into().ok()?;
                [a.clamp(0.0, 1.0), b, c.clamp(0.0, 1.0), d]
            }
            // Steps, and curves by points: at an even pace.
            None => return ["steps(", "step-", "linear("].iter().any(|p| s.starts_with(p)).then_some([0.0, 0.0, 1.0, 1.0]),
        },
    })
}
/// What only changes how a layer looks, where it is.
fn stays(property: &str) -> bool {
    ["color", "background", "opacity", "box-shadow", "text-shadow", "fill", "stroke", "filter", "backdrop-filter", "visibility", "outline", "text-decoration", "--"].iter().any(|p| property.starts_with(p)) || property.ends_with("-color")
}

/// Reads the values of [`NAMES`]. A layer turns as a whole: what takes the longest speaks for the rest.
pub(crate) fn read(values: &[Option<String>]) -> Option<Turn> {
    let of = |i: usize| values.get(i)?.as_deref().map(|v| cut(v, |c| c == ',')).filter(|v| !v.is_empty());
    let (mut names, mut long, mut waits, mut curves) = (vec![], vec![], vec![], vec![]);
    for one in of(0).unwrap_or_default() {
        let (mut name, mut times, mut by) = ("all", vec![], curve("ease"));
        for w in cut(one, char::is_whitespace) {
            match (time(w), curve(w)) {
                (Some(t), _) => times.push(t),
                (_, Some(c)) => by = Some(c),
                _ => name = w,
            }
        }
        names.push(name);
        long.push(times.first().copied().unwrap_or(0.0));
        waits.push(times.get(1).copied().unwrap_or(0.0));
        curves.push(by?)
    }
    names = of(1).unwrap_or(names);
    long = of(2).map(|v| v.into_iter().filter_map(time).collect()).unwrap_or(long);
    waits = of(3).map(|v| v.into_iter().filter_map(time).collect()).unwrap_or(waits);
    curves = of(4).map(|v| v.into_iter().filter_map(curve).collect()).unwrap_or(curves);
    if names.is_empty() {
        names.push("all")
    }
    let mut out: Option<Turn> = None;
    for (i, name) in names.iter().enumerate().filter(|n| *n.1 != "none") {
        fn nth<T: Copy>(v: &[T], i: usize) -> Option<T> {
            (!v.is_empty()).then(|| v[i % v.len()])
        }
        let (seconds, wait) = (nth(&long, i).unwrap_or(0.0).max(0.0), nth(&waits, i).unwrap_or(0.0));
        if seconds + wait <= 0.0 {
            continue;
        }
        let moves = !stays(name) || out.is_some_and(|t| t.moves);
        let new = Turn { wait, seconds, curve: nth(&curves, i).or(curve("ease"))?, moves };
        out = Some(match out {
            Some(t) if t.wait + t.seconds >= wait + seconds => Turn { moves, ..t },
            _ => new,
        })
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_transition_is_copied_where_it_is_one() {
        let css = ".a{transition: color .2s ease , width 1s!important} .transition{color:red} @supports (transition: all){} .b{ transition-duration:var(--d) }";
        let got = named(css);
        assert!(got.contains("--kalka-turn:color .2s ease , width 1s!important;--kalka-turn-property:initial!important"), "{got}");
        assert!(got.contains(";--kalka-turn-duration:var(--d)}"), "{got}");
        assert_eq!(got.matches("--kalka-turn:").count(), 1);
        let page = r#"<style>.a > b{transition:all 1s}</style><p style="transition:none">; transition: words</p>"#;
        let got = named_page(page);
        assert!(got.contains("--kalka-turn:none;") && got.ends_with(">; transition: words</p>") && got.matches("--kalka-turn:").count() == 2, "{got}")
    }
    #[test]
    fn its_values_are_read() {
        let of = |v: [&str; 5]| read(&v.map(|v| (!v.is_empty()).then(|| v.to_string())));
        assert_eq!(of([""; 5]), None);
        assert_eq!(of(["none", "", "", "", ""]), None);
        assert_eq!(of(["all 0s", "", "", "", ""]), None);
        let t = of(["color 150ms ease-in, transform .3s cubic-bezier(.1, 2, .3, 1) 50ms", "", "", "", ""]).unwrap();
        assert_eq!((t.seconds, t.wait, t.curve, t.moves), (0.3, 0.05, [0.1, 2.0, 0.3, 1.0], true));
        assert!(!of(["background-color .2s, border-color 1s", "", "", "", ""]).unwrap().moves);
        // The parts on their own, as Tailwind writes them.
        let t = of(["", "opacity, color", ".15s", "", "cubic-bezier(0.4, 0, 0.2, 1)"]).unwrap();
        assert_eq!((t.seconds, t.moves, t.curve[0]), (0.15, false, 0.4));
        assert_eq!(of(["all 1s", "", "2s", "", ""]).unwrap().seconds, 2.0)
    }
}
