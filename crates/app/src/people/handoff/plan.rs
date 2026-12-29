// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a page is made of, as someone who builds it reads it.
use kalka_doc::{Doc, Id, name};
use kalka_parts as parts;
use kalka_proto::clicks::{Click, Goes, clicks};
use kalka_proto::links::{in_order, screens};
use std::fmt::Write;

pub struct Screen {
    pub id: Id,
    pub name: String,
    pub size: (i64, i64),
    /// Its file's name, without the end.
    pub file: String,
}
/// A component the screens use, or the set its variants are in.
pub struct Part {
    of: Id,
    pub name: String,
    pub uses: usize,
    /// The variants they use, and the others.
    pub states: Vec<String>,
    pub others: Vec<String>,
}
pub struct Link {
    pub screen: String,
    pub layer: String,
    pub goes: To,
}
pub enum To {
    Screen(String),
    Back,
    Url(String),
}
pub struct Plan {
    pub name: String,
    pub screens: Vec<Screen>,
    pub parts: Vec<Part>,
    pub links: Vec<Link>,
}

impl Plan {
    pub fn of(d: &Doc, page: usize, name: String, size: impl Fn(Id) -> (f32, f32)) -> Plan {
        let mut ids = in_order(d, page);
        // The copies for other widths come after.
        ids.extend(screens(d, page).into_iter().filter(|s| !d.has_attr(*s, name::HIDDEN) && kalka_proto::links::source(d, *s).is_some()));
        let mut all: Vec<Screen> = vec![];
        let mut used = vec![];
        for id in &ids {
            let name = d.layer_name(*id);
            let (w, h) = size(*id);
            let file = file_name(&name, |f| all.iter().any(|s| s.file == f));
            all.push(Screen { id: *id, name, size: (w.round() as i64, h.round() as i64), file });
            count(d, *id, &mut used)
        }
        used.sort_by(|a, b| b.uses.cmp(&a.uses).then_with(|| a.name.cmp(&b.name)));
        for p in used.iter_mut().filter(|p| parts::is_set(d, p.of)) {
            p.states.sort();
            p.others = parts::variants(d, p.of).into_iter().map(|v| state(d, v)).filter(|s| !s.is_empty() && !p.states.contains(s)).collect();
        }
        let link = |c: Click| Link {
            screen: d.layer_name(c.screen),
            layer: d.layer_name(c.layer),
            goes: match c.goes {
                Goes::Screen(s) => To::Screen(d.layer_name(s)),
                Goes::Back => To::Back,
                Goes::Url(u) => To::Url(u),
            },
        };
        Plan { name, links: clicks(d, &ids).into_iter().map(link).collect(), screens: all, parts: used }
    }

    /// The page a developer reads first, as Markdown. In English, as their code is.
    pub fn page(&self) -> String {
        let mut out = format!(
            "# Handoff: {}\n\nMade by Kalka from the design. Each screen opens in a browser as it was designed; its HTML and CSS are a starting point, not the final code.\n\n## Screens\n\n",
            plain(&self.name)
        );
        let none = "None on this page.\n";
        let list = |s: &[String]| s.iter().map(|s| plain(s)).collect::<Vec<_>>().join("; ");
        for s in &self.screens {
            let _ = writeln!(out, "- [{}](screens/{}.html), {} × {}", plain(&s.name), s.file, s.size.0, s.size.1);
        }
        out += "\n## Components\n\n";
        if self.parts.is_empty() {
            out += none
        }
        for p in &self.parts {
            let _ = writeln!(out, "- **{}**, used {}×", plain(&p.name), p.uses);
            if !p.states.is_empty() {
                let _ = writeln!(out, "  - States used: {}", list(&p.states));
            }
            if !p.others.is_empty() {
                let _ = writeln!(out, "  - Other states: {}", list(&p.others));
            }
        }
        out += "\n## Interactions\n\n";
        if self.links.is_empty() {
            out += none
        }
        for l in &self.links {
            let goes = match &l.goes {
                To::Screen(s) => format!("goes to {}", plain(s)),
                To::Back => "goes back".into(),
                To::Url(u) => format!("opens {}", plain(u)),
            };
            let _ = writeln!(out, "- {} › **{}**: {goes}", plain(&l.screen), plain(&l.layer));
        }
        out + "\n## Files\n\n`screens/` holds each screen as a page of its own, with its images and fonts in the folder beside it.\n"
    }
}

fn state(d: &Doc, variant: Id) -> String {
    parts::variant_values(d, variant).iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join(", ")
}
fn count(d: &Doc, id: Id, out: &mut Vec<Part>) {
    if d.has_attr(id, name::HIDDEN) {
        return;
    }
    if parts::is_instance(d, id)
        && let Some(main) = parts::component_of(d, id)
    {
        let set = parts::set_of(d, main);
        let of = set.unwrap_or(main);
        let i = out.iter().position(|p| p.of == of).unwrap_or_else(|| {
            out.push(Part { of, name: d.layer_name(of), uses: 0, states: vec![], others: vec![] });
            out.len() - 1
        });
        out[i].uses += 1;
        let s = if set.is_some() { state(d, main) } else { String::new() };
        if !s.is_empty() && !out[i].states.contains(&s) {
            out[i].states.push(s)
        }
    }
    for c in d.layers(id) {
        count(d, c, out)
    }
}

/// A name as a file has it in a web address: words joined by dashes, unlike those `taken`.
fn file_name(name: &str, taken: impl Fn(&str) -> bool) -> String {
    let words: Vec<String> = name.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(str::to_lowercase).collect();
    let base: String = words.join("-").chars().take(48).collect();
    let base = match kalka_export::safe_name(base.trim_end_matches('-')) {
        _ if words.is_empty() => "screen".to_string(),
        s => s,
    };
    (1..).map(|n| if n == 1 { base.clone() } else { format!("{base}-{n}") }).find(|f| !taken(f)).unwrap_or(base)
}
/// Words of the design in a line of Markdown: nothing in them is markup.
fn plain(s: &str) -> String {
    let mut out = String::new();
    for c in s.split_whitespace().collect::<Vec<_>>().join(" ").chars() {
        if "\\`*_[]<>|".contains(c) {
            out.push('\\')
        }
        out.push(c)
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_tells_what_is_built_with_what() {
        let mut d = Doc::new();
        let (body, _) = d.read_page(concat!(
            r#"<div data-kalka-id="set" data-kalka-type="component-set" data-kalka-name="Button" hidden>"#,
            r#"<div data-kalka-id="on" data-kalka-type="component" data-kalka-props='{"componentPropertyValues":{"State":"On"}}'></div>"#,
            r#"<div data-kalka-id="off" data-kalka-type="component" data-kalka-props='{"componentPropertyValues":{"State":"Off"}}'></div></div>"#,
            r#"<div data-kalka-id="a" data-kalka-name="Home *new*"><div data-kalka-type="instance" data-kalka-props='{"componentId":"on"}'></div><div data-kalka-type="instance" data-kalka-props='{"componentId":"on"}'></div></div>"#,
            r#"<div data-kalka-id="b" data-kalka-name="Home / New"></div>"#
        ));
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page 1".into(), file: "pages/a.html".into(), body, head: String::new(), internal: false });
        let p = Plan::of(&d, 0, "Shop".into(), |_| (390.4, 844.0));
        assert_eq!(p.screens.iter().map(|s| s.file.as_str()).collect::<Vec<_>>(), ["home-new", "home-new-2"]);
        assert_eq!((p.parts.len(), p.parts[0].uses, p.parts[0].states.len()), (1, 2, 1));
        let page = p.page();
        for said in ["- [Home \\*new\\*](screens/home-new.html), 390 × 844", "- **Button**, used 2×\n  - States used: State=On\n  - Other states: State=Off", "## Interactions\n\nNone"] {
            assert!(page.contains(said), "{said}\n{page}")
        }
    }
}
