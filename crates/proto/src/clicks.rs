// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a click does on each screen, for those who have no Kalka: only what a web page can do too.
use crate::links::same_width;
use crate::model::{self, Action, Do, On, every};
use kalka_doc::{Doc, Id, name};

#[derive(Clone, PartialEq, Debug)]
pub enum Goes {
    Screen(Id),
    Back,
    /// A web address.
    Url(String),
}
#[derive(Clone, PartialEq, Debug)]
pub struct Click {
    pub screen: Id,
    pub layer: Id,
    pub goes: Goes,
}

/// The clicks of `screens`, that lead to no other screen than those.
pub fn clicks(d: &Doc, screens: &[Id]) -> Vec<Click> {
    let mut out = vec![];
    for s in screens {
        look(d, *s, *s, screens, &mut out)
    }
    out
}
fn look(d: &Doc, layer: Id, screen: Id, screens: &[Id], out: &mut Vec<Click>) {
    if d.has_attr(layer, name::HIDDEN) {
        return;
    }
    let pressed = model::read(d, layer).into_iter().filter(|r| matches!(r.trigger.on, Some(On::Click | On::Press | On::Down | On::Up)));
    // A layer does one thing there: the first it can.
    if let Some(goes) = pressed.into_iter().find_map(|r| every(&r.actions).into_iter().find_map(|a| goes(d, a, screen, screens))) {
        out.push(Click { screen, layer, goes })
    }
    for c in d.layers(layer) {
        look(d, c, screen, screens, out)
    }
}
fn goes(d: &Doc, a: &Action, from: Id, screens: &[Id]) -> Option<Goes> {
    match a.kind? {
        Do::Back | Do::Close => Some(Goes::Back),
        Do::Url => {
            let start = a.url.trim().to_ascii_lowercase();
            (start.starts_with("https://") || start.starts_with("http://")).then(|| Goes::Url(a.url.trim().into()))
        }
        Do::Navigate | Do::Overlay | Do::Swap => {
            let to = d.artboard_of(d.by_kalka_id(&a.to)?)?;
            let to = d.page_of(from).map_or(to, |p| same_width(d, p, from, to));
            screens.contains(&to).then_some(Goes::Screen(to))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::guess::tests::{at, page};
    use crate::model::{Reaction, write};

    #[test]
    fn a_click_does_what_a_page_can() {
        let mut d = page(concat!(
            r#"<div data-kalka-id="a"><p data-kalka-id="a1">Go</p><p data-kalka-id="a2">Site</p><p data-kalka-id="a3">Files</p><div hidden><p data-kalka-id="a4">Go</p></div></div>"#,
            r#"<div data-kalka-id="b"><p data-kalka-id="b1">Back</p><p data-kalka-id="b2">Hidden</p></div><div data-kalka-id="c" hidden></div>"#
        ));
        let press = |a: Action| {
            let mut r = Reaction::to("");
            r.actions = vec![a];
            [r]
        };
        for (from, a) in [
            ("a1", Action::to(Do::Navigate, "b")),
            ("a2", Action::address("https://kalka.design")),
            ("a3", Action::address("file:///etc/passwd")),
            ("a4", Action::to(Do::Navigate, "b")),
            ("b1", Action::new(Do::Back)),
            ("b2", Action::to(Do::Navigate, "c")),
        ] {
            let id = at(&d, from);
            write(&mut d, id, &press(a))
        }
        let [a, b] = ["a", "b"].map(|i| at(&d, i));
        let got: Vec<_> = clicks(&d, &[a, b]).into_iter().map(|c| (c.screen, c.layer, c.goes)).collect();
        assert_eq!(got, [(a, at(&d, "a1"), Goes::Screen(b)), (a, at(&d, "a2"), Goes::Url("https://kalka.design".into())), (b, at(&d, "b1"), Goes::Back)])
    }

    #[test]
    fn a_phone_screen_leads_to_phone_screens() {
        let mut d = page(concat!(
            r#"<div data-kalka-id="a" style="width:1440px"><p data-kalka-id="a1">Go</p></div><div data-kalka-id="b" style="width:1440px"></div>"#,
            r#"<div data-kalka-id="pa" style="width:390px"><p data-kalka-id="p1">Go</p></div><div data-kalka-id="pb" style="width:390px"></div>"#
        ));
        for (copy, of) in [("pa", "a"), ("pb", "b")] {
            let id = at(&d, copy);
            kalka_style::props::set(&mut d, id, [("responsiveSource", Some(of.into()))])
        }
        for from in ["a1", "p1"] {
            let mut r = Reaction::to("");
            r.actions = vec![Action::to(Do::Navigate, "b")];
            let id = at(&d, from);
            write(&mut d, id, &[r])
        }
        let ids = ["a", "b", "pa", "pb"].map(|i| at(&d, i));
        assert_eq!(clicks(&d, &ids).into_iter().map(|c| c.goes).collect::<Vec<_>>(), [Goes::Screen(ids[1]), Goes::Screen(ids[3])])
    }
}
