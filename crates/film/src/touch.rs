// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The rules a written page has for the pointer and the keyboard, `a:hover` or `input:focus`: which layers they are
//! about, so that a page is only drawn again when the pointer comes to one of those.
use kalka_doc::{Doc, Id, Kind, Name, name};

/// What stands right before a `:hover` in a selector: the tag, the classes and the id an element needs.
#[derive(Clone, PartialEq, Debug, Default)]
struct Wants {
    state: &'static str,
    tag: String,
    classes: Vec<String>,
    id: String,
}
/// The states a page may have rules for.
const STATES: [&str; 5] = ["hover", "active", "focus", "focus-visible", "focus-within"];
impl Wants {
    /// Reads the end of a selector, up to its state.
    fn of(before: &str, state: &'static str) -> Wants {
        let mut out = Wants { state, ..Wants::default() };
        // Brackets hold anything: an element is taken for one that has it.
        let mut deep = 0;
        let start = before.char_indices().rev().find(|(_, c)| {
            match c {
                ')' | ']' => deep += 1,
                '(' | '[' if deep > 0 => deep -= 1,
                '(' | '[' => return true,
                _ => {}
            }
            deep == 0 && (c.is_whitespace() || matches!(c, '>' | '+' | '~' | ',' | '{' | '}' | ';' | '/'))
        });
        let mut rest = start.map_or(before, |(i, c)| &before[i + c.len_utf8()..]);
        let mut sort = 't';
        while !rest.is_empty() {
            let end = rest.find(|c| matches!(c, '.' | '#' | ':' | '[' | '(')).unwrap_or(rest.len());
            let word = rest[..end].to_string();
            // An escape, as in `.md\:flex`, is not worth reading: any element will do.
            if word.contains('\\') {
                return Wants { state, ..Wants::default() };
            }
            match sort {
                't' if word != "*" && word != "&" => out.tag = word.to_ascii_lowercase(),
                '.' => out.classes.push(word),
                '#' => out.id = word,
                _ => {}
            }
            let Some(c) = rest[end..].chars().next() else { break };
            sort = c;
            rest = &rest[end + 1..];
            if matches!(c, '[' | '(') {
                let close = if c == '[' { ']' } else { ')' };
                rest = rest.find(close).map_or("", |i| &rest[i + 1..]);
                sort = ' '
            }
        }
        out
    }
    fn fits(&self, d: &Doc, id: Id) -> bool {
        let has = |c: &String| d.attr(id, name::CLASS).split_whitespace().any(|w| w == c);
        (self.tag.is_empty() || d.node(id).tag().eq_ignore_ascii_case(&self.tag)) && self.classes.iter().all(has) && (self.id.is_empty() || d.attr(id, Name::of("id")) == self.id)
    }
}
fn read(css: &str, out: &mut Vec<Wants>) {
    for state in STATES {
        for (at, _) in css.match_indices(state).filter(|(at, s)| *at > 0 && css.as_bytes()[at - 1] == b':' && !css[at + s.len()..].starts_with(|c: char| c == '-' || c.is_alphanumeric())) {
            // `:hover` alone is any element, and `@media (hover: hover)` is no selector.
            let w = Wants::of(&css[..at - 1], state);
            if !out.contains(&w) {
                out.push(w)
            }
        }
    }
}

/// The rules of one frame for the pointer and the keyboard.
#[derive(Default, Debug)]
pub(crate) struct Touch(Vec<Wants>);
impl Touch {
    pub fn of(d: &Doc, frame: Id) -> Touch {
        let mut out = vec![];
        for s in d.shown_sheets() {
            read(&s.css, &mut out)
        }
        for n in d.walk(frame).filter(|n| d.node(*n).kind() == Kind::Raw && d.node(*n).text().starts_with("<style")) {
            read(d.node(n).text(), &mut out)
        }
        Touch(out)
    }
    /// The states of the layers that a rule may be about: those under the pointer, and those around what has
    /// the keyboard.
    pub fn on(&self, d: &Doc, now: &State) -> Vec<(Id, String)> {
        let mut out = vec![];
        let mut add = |state: &str, all: &[Id]| out.extend(all.iter().filter(|i| self.0.iter().any(|w| w.state == state && w.fits(d, **i))).map(|i| (*i, state.to_string())));
        add("hover", now.under);
        if now.held {
            add("active", now.under)
        }
        if let Some((id, seen)) = now.focus {
            add("focus", &[id]);
            if seen {
                add("focus-visible", &[id])
            }
            add("focus-within", &d.up(id).collect::<Vec<_>>())
        }
        out
    }
    /// A rule says how this one looks with the keyboard.
    pub fn shows_focus(&self, d: &Doc, id: Id) -> bool {
        self.0.iter().any(|w| w.state.starts_with("focus") && w.state != "focus-within" && w.fits(d, id))
    }
}

/// What the pointer and the keyboard are on in a frame.
#[derive(Clone, Copy, Default)]
pub(crate) struct State<'a> {
    pub under: &'a [Id],
    pub held: bool,
    /// The element that has the keyboard, and whether to show it: not after a click, but in a field.
    pub focus: Option<(Id, bool)>,
}

/// Whether an element of a written page takes the keyboard, `by_tab` or by a click.
pub(crate) fn takes_focus(d: &Doc, id: Id, by_tab: bool) -> bool {
    let (tag, has) = (d.node(id).tag(), |n: &str| d.has_attr(id, Name::of(n)));
    let by_itself = match tag {
        "a" | "area" => has("href"),
        "button" | "input" | "select" | "textarea" => !has("disabled"),
        "summary" => true,
        _ => false,
    };
    match d.attr(id, Name::of("tabindex")).trim().parse::<i32>() {
        Ok(n) => !has("disabled") && (n >= 0 || !by_tab),
        Err(_) => by_itself,
    }
}
/// Whether it shows it has the keyboard even after a click.
pub(crate) fn is_written_in(d: &Doc, id: Id) -> bool {
    kalka_proto::control::is_html_field(d, id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_layers_a_rule_is_about_are_touched() {
        let mut d = Doc::new();
        let css = "@media (hover: hover) { .menu > a.link:not(.off):hover, #go:active { color: red } } .md\\:x:hover{} a::before{content:':hover'}";
        let (body, _) = d.read_page(&format!(r#"<body><div class="menu"><style>{css}</style><a class="link big"></a><p id="go"></p><i></i></div></body>"#));
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "P".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
        let menu = d.layers(body).next().unwrap();
        let [a, p, i] = [0, 1, 2].map(|n| d.layers(menu).nth(n).unwrap());
        let mut only = vec![];
        read(css.split(" .md").next().unwrap(), &mut only);
        let t = Touch(only);
        let on = |t: &Touch, under: &[Id], held| t.on(&d, &State { under, held, focus: None });
        assert_eq!(on(&t, &[a, menu], false), [(a, "hover".to_string())]);
        assert_eq!((on(&t, &[p, menu], true), on(&t, &[p], false)), (vec![(p, "active".into())], vec![]));
        assert!(on(&t, &[i, menu], true).is_empty());
        // What is not understood is about any layer.
        assert_eq!(on(&Touch::of(&d, menu), &[i], false).len(), 1)
    }
    #[test]
    fn the_keyboard_has_rules_too() {
        let mut d = Doc::new();
        let (body, _) = d.read_page(r#"<body><form class="f"><input><button disabled></button><a>no</a><a href="x">yes</a><div tabindex="-1"></div></form></body>"#);
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "P".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
        let form = d.layers(body).next().unwrap();
        let all: Vec<Id> = d.layers(form).collect();
        assert_eq!(all.iter().map(|i| takes_focus(&d, *i, true)).collect::<Vec<_>>(), [true, false, false, true, false]);
        assert!(takes_focus(&d, all[4], false) && is_written_in(&d, all[0]) && !is_written_in(&d, all[3]));
        let mut only = vec![];
        read("input:focus{} a:focus-visible{} .f:focus-within{}", &mut only);
        let t = Touch(only);
        let on = |i: usize, seen| t.on(&d, &State { focus: Some((all[i], seen)), ..State::default() }).into_iter().map(|x| x.1).collect::<Vec<_>>();
        assert_eq!((on(0, true), on(3, true), on(3, false)), (vec!["focus".to_string(), "focus-within".into()], vec!["focus-visible".to_string(), "focus-within".into()], vec!["focus-within".to_string()]));
        assert!(t.shows_focus(&d, all[0]) && !t.shows_focus(&d, form))
    }
}
