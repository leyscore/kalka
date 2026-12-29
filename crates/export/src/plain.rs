// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A piece of a design with nothing left to look up, for a site that has none of the document's sheets: each layer
//! says all of its own look in its `style`, variables and classes replaced by what they are worth, and beside it what
//! it has otherwise on a tablet, on a phone and under the pointer.
use crate::html::{Web, shown_kids};
use crate::look::{Look, Paper};
use crate::site::{Board, boards, web};
use crate::sheet::{self, Item};
use crate::{Read, Root};
use kalka_doc::{Doc, Id, Kind, escape_text, name};
use kalka_element::states_of;
use kalka_style::value;
use std::collections::BTreeSet;

/// What a layer has otherwise, as attributes beside its `style`.
pub const TABLET: &str = "data-kalka-tablet";
pub const PHONE: &str = "data-kalka-phone";
pub const HOVER: &str = "data-kalka-hover";
pub const FOCUS: &str = "data-kalka-focus";
pub const PRESSED: &str = "data-kalka-pressed";
/// How a link to another artboard starts: its identifier comes after.
pub const PAGE: &str = "kalka-page:";
/// A value that takes back what a computer has.
pub const NOTHING: &str = "-";

/// What a design has that nothing says here.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Lost {
    /// It moves by itself or when one comes to it.
    Moves,
    /// Something drawn before or after a layer by a rule.
    Beside,
    /// The same page drawn apart for phones, with layers of its own.
    PhoneApart,
    /// Films, sounds, 3D, form fields.
    Kind,
}
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Plain {
    pub html: String,
    pub name: String,
    pub lost: BTreeSet<Lost>,
    /// The fonts its words are in, by their names.
    pub fonts: BTreeSet<String>,
    /// It is an artboard: a page and not a piece of one.
    pub whole: bool,
}

/// `roots` are the artboards of the page of the document, `id` is one of them or a layer in one.
pub fn plain(d: &Doc, roots: &[Root], id: Id, read: Read) -> Option<Plain> {
    let page = d.page_of(id)?;
    let own;
    let mut all = boards(d, roots);
    let top = d.artboard_of(id).unwrap_or(id);
    if !all.iter().any(|b| b.root.id == top) {
        // A small artboard is no page of a site, but one sends it all the same.
        own = Root { id: top, rect: [0.0, 0.0, value::px(&d.look(top, "width")).unwrap_or(0.0), value::px(&d.look(top, "height")).unwrap_or(0.0)] };
        all.push(Board { root: own, name: d.layer_name(top), route: d.attr(top, name::KALKA_ID).into(), phone: None })
    }
    // An address says which artboard: only the site knows where its page is.
    for b in &mut all {
        b.route = d.attr(b.root.id, name::KALKA_ID).into()
    }
    let screens: Vec<Id> = all.iter().map(|b| b.root.id).collect();
    let web = web(d, &all, &screens, &|r| format!("{PAGE}{r}"));
    let mut w = Writer { d, p: Paper::new(d, read, page, &[]), web, out: Plain { name: d.layer_name(id), whole: id == top, ..Plain::default() }, top: id };
    if all.iter().any(|b| b.root.id == top && b.phone.is_some()) {
        w.out.lost.insert(Lost::PhoneApart);
    }
    w.layer(id, false);
    Some(w.out)
}

struct Writer<'a> {
    d: &'a Doc,
    p: Paper<'a>,
    web: Web,
    out: Plain,
    top: Id,
}
impl Writer<'_> {
    /// All a layer says of its look, with what its words take from what is around them.
    fn look(&self, id: Id) -> Look {
        let mut all = self.p.look(id);
        if self.d.is_text_layer(id) || self.d.node(id).tag() == "button" {
            all = self.p.with_inherited(id, all)
        }
        let mut out = Look(all.0.iter().filter(|x| !x.0.starts_with("--")).map(|x| (x.0.clone(), self.p.worth(id, &x.1).into_owned())).collect());
        let twin = self.web.narrow.values().flatten().any(|t| t.1 == id && self.web.narrow.get(&self.top).is_some_and(|n| n.iter().any(|x| x.1 == id)));
        if id == self.top || twin {
            self.loose(id, &mut out)
        }
        // The look of a title or of a button is the site's own when nothing is said.
        let tag = self.d.node(id).tag();
        if let Some((size, weight)) = crate::look::title(tag) {
            for (n, v) in [("font-size", size), ("font-weight", weight)] {
                if !out.has(n) && !out.has("font") {
                    out.put(n, v)
                }
            }
        }
        if self.d.is_text_layer(id) || tag == "button" || tag == "a" {
            for side in ["margin-top", "margin-right", "margin-bottom", "margin-left"] {
                if !out.has(side) {
                    out.put(side, "0")
                }
            }
        }
        out.0.retain(|x| !matches!(x.0.as_str(), "cursor" | "animation" | "transition" | "user-select" | "pointer-events" | "will-change" | "-webkit-font-smoothing") && !x.1.trim().is_empty());
        out
    }
    /// The piece itself goes somewhere else: where it stood says nothing any more, and it takes the width there is.
    fn loose(&self, id: Id, out: &mut Look) {
        let anchors = matches!(out.get("position"), "absolute" | "fixed" | "sticky" | "relative") || self.d.is_artboard(id);
        out.0.retain(|x| !crate::look::is_placing(&x.0));
        let mut kids = self.d.layers(id).peekable();
        let by_hand = kids.peek().is_some() && kids.all(|c| matches!(self.p.look(c).get("position"), "absolute" | "fixed"));
        if anchors && self.d.layers(id).any(|c| self.p.look(c).get("position") == "absolute") {
            out.put("position", "relative")
        }
        let wide = value::px(out.get("width")).unwrap_or(0.0);
        let board = self.d.artboard_of(id).and_then(|a| value::px(&self.d.look(a, "width"))).unwrap_or(0.0);
        if self.d.is_artboard(id) || wide > 0.0 && wide >= board * 0.9 {
            out.put("width", "100%")
        }
        if self.d.is_artboard(id) {
            let tall = out.take("height");
            if by_hand && value::px(&tall).is_some() {
                out.put("min-height", tall)
            }
            out.0.retain(|x| !x.0.starts_with("overflow"))
        }
    }
    /// What the second has otherwise.
    fn otherwise(was: &Look, now: &Look) -> Look {
        let mut out = Look(now.0.iter().filter(|x| was.get(&x.0) != x.1).cloned().collect());
        // What comes from around is the same there.
        for (n, _) in was.0.iter().filter(|x| !now.has(&x.0) && !crate::look::is_inherited(&x.0)) {
            out.put(n, NOTHING)
        }
        out
    }
    fn attrs(&mut self, id: Id) {
        let base = self.look(id);
        let mut all = vec![("style", sheet::text(&base.clone().compact().0))];
        let (mut tablet, mut phone) = (None, None);
        for (width, twin) in self.web.narrow.get(&id).into_iter().flatten() {
            let own = Self::otherwise(&base, &self.look(*twin));
            *(if *width <= 767 { &mut phone } else { &mut tablet }) = Some(own)
        }
        for (n, own) in [(TABLET, tablet), (PHONE, phone)] {
            if let Some(o) = own.filter(|o| !o.0.is_empty()) {
                all.push((n, sheet::text(&o.0)))
            }
        }
        let mut states: Vec<(&str, Vec<(String, String)>)> = vec![];
        // The document's own sheets first: those of the artboard come after them.
        for i in &self.p.sheet {
            let Item::Rule { selector, body } = i else { continue };
            for one in value::list(selector) {
                let all = sheet::compounds(one);
                let [a] = all.as_slice() else { continue };
                if let Some(n) = (if let [p] = a.pseudo.as_slice() { state(p.trim_start_matches(':')) } else { None }).filter(|_| self.p.is(id, a)) {
                    states.push((n, kalka_doc::decls(body).map(|x| (x.0.to_string(), self.p.worth(id, x.1).into_owned())).collect()))
                }
            }
        }
        for s in states_of(self.d, id) {
            if !s.pseudo.is_empty() {
                self.out.lost.insert(Lost::Beside);
                continue;
            }
            // Only what happens to the layer itself, in any window.
            let ([on], true) = (s.on.as_slice(), s.media.is_empty()) else { continue };
            let Some(n) = state(&on.name).filter(|_| on.node == id) else { continue };
            states.push((n, s.values.iter().map(|(k, v)| (k.clone(), self.p.worth(id, v).into_owned())).collect()))
        }
        for n in [HOVER, FOCUS, PRESSED] {
            let mut own = Look::default();
            states.iter().filter(|s| s.0 == n).flat_map(|s| &s.1).for_each(|(k, v)| own.put(k, v.trim_end_matches("!important").trim()));
            all.push((n, sheet::text(&own.0)))
        }
        let said = self.p.look(id);
        if said.has("animation") || self.d.attr(id, name::CLASS).contains("kalka-") {
            self.out.lost.insert(Lost::Moves);
        }
        if self.d.is_text_layer(id) {
            let first = base.get("font-family").split(',').next().unwrap_or("").trim().trim_matches(['"', '\'']).to_string();
            if !first.is_empty() {
                self.out.fonts.insert(first);
            }
        }
        for (n, v) in all {
            if !v.is_empty() {
                self.attr(n, &v)
            }
        }
    }
    fn attr(&mut self, n: &str, v: &str) {
        self.out.html += &format!(" {n}=\"{}\"", v.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;"))
    }
    /// `linked`: a link is around already, and it holds no other.
    fn layer(&mut self, id: Id, linked: bool) {
        let d = self.d;
        let tag = d.node(id).tag();
        if d.node(id).kind() != Kind::Element || d.is_text_layer(id) && d.children(id).next().is_none() {
            return;
        }
        if tag == "svg" {
            return self.drawing(id);
        }
        if matches!(tag, "video" | "audio" | "canvas" | "iframe" | "input" | "select" | "textarea" | "model-viewer" | "script" | "style") {
            if !matches!(tag, "script" | "style") {
                self.out.lost.insert(Lost::Kind);
            }
            return;
        }
        let to = if linked { None } else { self.web.links.get(&id).cloned().or_else(|| Some(d.attr(id, name::HREF).to_string()).filter(|h| tag == "a" && !h.is_empty())) };
        let says = d.is_text_layer(id);
        let tag = match tag {
            _ if to.is_some() && !matches!(tag, "h1" | "h2" | "h3" | "h4" | "h5" | "h6") => "a",
            "a" if to.is_none() => "div",
            t => t,
        };
        self.out.html += &format!("<{tag}");
        self.attr("data-kalka-name", &d.layer_name(id));
        if says {
            self.attr("data-kalka-type", "text")
        }
        if let Some(t) = &to {
            if tag == "a" { self.attr("href", t) } else { self.attr("data-kalka-to", t) }
        }
        if tag == "img" {
            self.attr("src", d.attr(id, name::SRC));
            self.attr("alt", d.attr(id, kalka_doc::Name::of("alt")));
            self.attrs(id);
            self.out.html.push('>');
            return;
        }
        self.attrs(id);
        self.out.html.push('>');
        let linked = linked || to.is_some();
        if says {
            for c in d.children(id).collect::<Vec<_>>() {
                self.words(c)
            }
        } else {
            for c in shown_kids(d, id) {
                if d.node(c).kind() == Kind::Text {
                    // Words beside layers become a layer: a site has no place for them otherwise.
                    if !d.node(c).text().trim().is_empty() {
                        self.out.html += "<p data-kalka-type=\"text\" style=\"margin: 0\">";
                        self.words(c);
                        self.out.html += "</p>"
                    }
                } else {
                    self.layer(c, linked)
                }
            }
        }
        self.out.html += &format!("</{tag}>")
    }
    /// What is in a sentence.
    fn words(&mut self, id: Id) {
        let d = self.d;
        match d.node(id).kind() {
            Kind::Text => escape_text(&mut self.out.html, d.node(id).text()),
            Kind::Element => {
                let tag = d.node(id).tag();
                if tag == "br" {
                    self.out.html += "<br>";
                    return;
                }
                self.out.html += &format!("<{tag}");
                if tag == "a" {
                    self.attr("href", d.attr(id, name::HREF))
                }
                let look = self.p.look(id);
                let css: Vec<_> = look.0.iter().filter(|x| !x.0.starts_with("--")).map(|x| (x.0.clone(), self.p.worth(id, &x.1).into_owned())).collect();
                if !css.is_empty() {
                    self.attr("style", &sheet::text(&css))
                }
                self.out.html.push('>');
                for c in d.children(id).collect::<Vec<_>>() {
                    self.words(c)
                }
                self.out.html += &format!("</{tag}>")
            }
            _ => {}
        }
    }
    /// A drawing as it is, its colours worth what they are.
    fn drawing(&mut self, id: Id) {
        let html = self.d.outer_html(id);
        let cut = html.find('>').unwrap_or(0);
        // Its own look is said again with the rest.
        let open = without(&without(&without(&html[..cut], " style=\""), " data-kalka-props=\""), " data-kalka-id=\"");
        let color = self.p.with_inherited(id, self.p.look(id)).get("color").to_string();
        self.out.html += open.trim_end_matches('/');
        let mut base = self.look(id);
        if !base.has("color") && html.contains("currentColor") && !color.is_empty() {
            base.put("color", self.p.worth(id, &color).into_owned())
        }
        self.attr("style", &sheet::text(&base.compact().0));
        self.out.html += &self.p.worth(id, &html[cut..])
    }
}
fn state(pseudo: &str) -> Option<&'static str> {
    match pseudo {
        "hover" => Some(HOVER),
        "focus" | "focus-visible" => Some(FOCUS),
        "active" => Some(PRESSED),
        _ => None,
    }
}
fn without(open: &str, name: &str) -> String {
    match open.split_once(name).and_then(|(a, b)| Some((a, b.split_once('"')?.1))) {
        Some((a, b)) => format!("{a}{b}"),
        None => open.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_piece_says_all_of_its_look() {
        let mut d = Doc::new();
        d.read_sheet("styles.css", ":root { --ink: #112233 } .go:hover { background-color: var(--ink) } .go { padding: 12px 20px; background-color: #fff }");
        let html = concat!(
            r#"<div data-kalka-id="h" data-kalka-name="Home" style="width: 1200px; height: 900px; color: var(--ink); font-family: Lora, serif; display: flex; flex-direction: column">"#,
            r#"<section data-kalka-id="s" data-kalka-name="Hero" style="position: absolute; left: 0; top: 20px; width: 1200px; padding: 40px"><h1 data-kalka-id="t" style="font-size: 80px">Fresh <b>bread</b></h1>"#,
            r#"<button data-kalka-id="g" class="go">See &amp; buy</button><svg viewBox="0 0 2 2" style="width: 20px; height: 20px"><path d="M0 0h2" stroke="var(--ink)"/></svg><img src="../assets/a.png" alt="A &quot;loaf&quot;" style="width: 50%"></section></div>"#,
            r#"<div data-kalka-id="p" data-kalka-props='{"responsiveSource":"h"}' style="width: 390px; height: 900px"><section data-kalka-props='{"responsiveSource":"s"}' style="width: 390px; padding: 16px"><h1 data-kalka-props='{"responsiveSource":"t"}' style="font-size: 40px">Fresh <b>bread</b></h1></section></div>"#,
            r#"<div data-kalka-id="o" data-kalka-name="Shop" style="width: 1200px; height: 900px"></div>"#
        );
        let (body, _) = d.read_page(&format!("<html><body>{html}</body></html>"));
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "P".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
        let go = d.by_kalka_id("g").unwrap();
        use kalka_proto::model::{Action, Do, On, Reaction};
        kalka_proto::model::write(&mut d, go, &[Reaction::new(On::Click, vec![Action::to(Do::Navigate, "o")])]);
        let px = |i, n| value::px(&d.look(i, n));
        let roots = crate::site::roots_of(&d, 0, &|i| Some([0.0, 0.0, px(i, "width")?, px(i, "height")?]));
        let p = plain(&d, &roots, d.by_kalka_id("s").unwrap(), &|_| None).unwrap();
        println!("{}", p.html);
        assert!(!p.html.contains("var("), "{}", p.html);
        let of = |n: &str| p.html.split('<').find(|t| t.starts_with(n)).unwrap().to_string();
        let hero = of("section");
        assert!(hero.contains("width: 100%") && !hero.contains("top: 20px") && hero.contains("data-kalka-phone=\"") && hero.contains("padding"), "{hero}");
        let title = of("h1");
        assert!(title.contains("font-size: 80px") && title.contains("color: #112233") && title.contains("Lora") && title.contains("data-kalka-phone=\"font-size: 40px\""), "{title}");
        let button = of("a ");
        assert!(button.contains("href=\"kalka-page:o\"") && button.contains("data-kalka-hover=\"background-color: #112233\"") && button.contains("See &amp; buy"), "{button}");
        assert!(p.html.contains("stroke=\"#112233\"") && p.html.contains("A &quot;loaf&quot;") && p.html.contains("Fresh <b>bread</b>"));
        assert!(p.fonts.contains("Lora") && !p.whole);
        let page = plain(&d, &roots, d.by_kalka_id("h").unwrap(), &|_| None).unwrap();
        assert!(page.whole && page.html.starts_with("<div data-kalka-name=\"Home\" style=\"") && page.html.split('>').next().unwrap().contains("width: 100%; min-height: 900px\""), "{}", page.html)
    }
}
