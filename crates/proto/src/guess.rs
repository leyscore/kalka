// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Links guessed from words: a button that says "Pricing" leads to the screen called so, a logo leads home.
use crate::links::{self, add_flow, flows, id_of, in_order};
use crate::model::{self, Reaction};
use kalka_doc::{Doc, Id, name};
use std::collections::HashSet;

/// Words that name the same screen in the languages Kalka speaks. The first stands for all.
const SAME: &[&[&str]] = &[
    &["home", "accueil", "inicio", "startseite", "index", "landing", "главная", "home page"],
    &["login", "log in", "sign in", "signin", "connexion", "se connecter", "connecte toi", "anmelden", "iniciar sesion", "accedi", "zaloguj", "войти", "вход"],
    &["signup", "sign up", "register", "create account", "create an account", "inscription", "s inscrire", "creer un compte", "registrieren", "registrarse", "registrati", "регистрация"],
    &["pricing", "prices", "plans", "tarifs", "prix", "preise", "precios", "prezzi", "цены"],
    &["contact", "contact us", "contactez nous", "kontakt", "contacto", "contatti"],
    &["about", "about us", "a propos", "qui sommes nous", "uber uns", "nosotros", "chi siamo"],
    &["features", "fonctionnalites", "funktionen", "caracteristicas", "funzionalita"],
    &["dashboard", "tableau de bord", "overview"],
    &["settings", "parametres", "reglages", "preferences", "einstellungen", "ajustes"],
    &["profile", "profil", "my account", "mon compte", "account", "compte"],
    &["cart", "basket", "panier", "warenkorb", "carrito", "carrello"],
    &["checkout", "paiement", "payment", "kasse", "pago", "pagamento"],
    &["blog", "articles", "news", "actualites"],
    &["docs", "documentation", "help", "aide", "support"],
];
/// Words of a screen's name that say it is a page, or a size.
const EMPTY: &[&str] = &["page", "screen", "ecran", "desktop", "web", "view", "vue", "mobile", "tablet", "phone", "v1", "v2", "v3"];

fn family(word: &str) -> &'static [&'static str] {
    SAME.iter().find(|f| f.contains(&word)).copied().unwrap_or(&[])
}
fn meaning(words: &str) -> &str {
    family(words).first().copied().unwrap_or(words)
}

/// A letter without its accent, in the languages of `SAME`.
fn plain(c: char) -> char {
    match c {
        'à'..='å' => 'a',
        'ç' => 'c',
        'è'..='ë' => 'e',
        'ì'..='ï' => 'i',
        'ñ' => 'n',
        'ò'..='ö' | 'ø' => 'o',
        'ù'..='ü' => 'u',
        'ý' | 'ÿ' => 'y',
        c => c,
    }
}
/// Lowercase words without accents or signs: "Se connecter →" reads "se connecter".
fn simple(text: &str) -> String {
    let lower: String = text.chars().flat_map(char::to_lowercase).map(|c| if c.is_alphanumeric() { plain(c) } else { ' ' }).collect();
    lower.split_whitespace().collect::<Vec<_>>().join(" ")
}
fn holds(words: &str, phrase: &str) -> bool {
    format!(" {words} ").contains(&format!(" {phrase} "))
}

/// What a screen can be called by: each part of "Kalka – Pricing page".
fn called(name: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let split = name.replace([':', '/', '|', '·'], "|").replace(" - ", "|").replace(" – ", "|").replace(" — ", "|");
    for part in split.split('|') {
        let part = simple(part);
        let words: Vec<&str> = part.split(' ').filter(|w| !w.is_empty() && !EMPTY.contains(w) && !w.bytes().all(|b| b.is_ascii_digit())).collect();
        let all = meaning(&words.join(" ")).to_string();
        if !all.is_empty() && !out.contains(&all) {
            out.push(all)
        }
    }
    out
}

/// The screen people start from: the first flow's, the one called home, or the first.
pub fn first_screen(d: &Doc, page: usize) -> Option<Id> {
    flows(d, page).first().map(|f| f.at).or_else(|| home(d, &in_order(d, page)))
}
fn home(d: &Doc, all: &[Id]) -> Option<Id> {
    all.iter().copied().find(|s| called(&d.layer_name(*s)).iter().any(|k| k == "home")).or(all.first().copied())
}

struct Guess<'a> {
    d: &'a Doc,
    names: Vec<(String, Id)>,
    home: Option<Id>,
    size: &'a dyn Fn(Id) -> Option<(f32, f32)>,
    out: Vec<(Id, Id)>,
    taken: HashSet<Id>,
}
impl Guess<'_> {
    /// By its whole meaning, else by the longest name it holds as whole words.
    fn screen_of(&self, words: &str) -> Option<Id> {
        let whole = meaning(words);
        if let Some(k) = self.names.iter().find(|k| k.0 == whole) {
            return Some(k.1);
        }
        let said = self.names.iter().flat_map(|(k, id)| {
            let all = family(k).iter().copied().chain([k.as_str()]);
            all.filter(|p| holds(words, p)).map(|p| (p.len(), *id)).max_by_key(|x| x.0)
        });
        said.max_by_key(|x| x.0).map(|x| x.1)
    }
    /// The button around a label, up to three layers above it; the label itself otherwise.
    fn button(&self, label: Id, screen: Id) -> Id {
        for p in self.d.up(label).skip(1).take_while(|p| *p != screen).take(3) {
            let d = self.d;
            if (self.size)(p).is_some_and(|(w, h)| w > 480.0 || h > 120.0) || d.layers(p).filter(|k| d.is_text_layer(*k)).count() > 1 {
                break;
            }
            let drawn = ["background", "background-color", "background-image", "border", "border-radius"].iter().any(|s| !d.look(p, s).is_empty());
            if drawn || matches!(d.node(p).tag(), "button" | "a") {
                return p;
            }
        }
        label
    }
    /// The layer to click and where it leads.
    fn guess(&self, id: Id, screen: Id) -> Option<(Id, Id)> {
        let d = self.d;
        if id != screen && holds(&simple(&d.layer_name(id)), "logo") {
            return Some((id, self.home?));
        }
        if !d.is_text_layer(id) {
            return None;
        }
        let text = d.text_of(id);
        let title = matches!(d.node(id).tag(), "h1" | "h2") || kalka_doc::px(&d.look(id, "font-size")).is_some_and(|s| s >= 28.0);
        if title || text.chars().count() > 40 {
            return None;
        }
        let words = simple(&text);
        if words.is_empty() || words.split(' ').count() > 4 {
            return None;
        }
        Some((self.button(id, screen), self.screen_of(&words)?))
    }
    fn look_in(&mut self, id: Id, screen: Id) {
        // What already does something is the person's.
        if self.d.has_attr(id, name::HIDDEN) || !model::read(self.d, id).is_empty() && id != screen {
            return;
        }
        if let Some((from, to)) = self.guess(id, screen) {
            if to != screen && self.d.up(from).take_while(|i| *i != screen).all(|i| model::read(self.d, i).is_empty()) && self.taken.insert(from) {
                self.out.push((from, to))
            }
            return;
        }
        for k in self.d.layers(id).collect::<Vec<_>>() {
            self.look_in(k, screen)
        }
    }
}

/// The links a page's words suggest for layers that lead nowhere yet, each from a layer to a screen.
/// `size` measures a layer, when it is known.
pub fn suggested(d: &Doc, page: usize, size: &dyn Fn(Id) -> Option<(f32, f32)>) -> Vec<(Id, Id)> {
    let screens = in_order(d, page);
    if screens.len() < 2 {
        return vec![];
    }
    let mut names: Vec<(String, Id)> = vec![];
    for s in &screens {
        for k in called(&d.layer_name(*s)) {
            if names.iter().all(|x| x.0 != k) {
                names.push((k, *s))
            }
        }
    }
    let mut g = Guess { d, names, home: home(d, &screens), size, out: vec![], taken: HashSet::new() };
    for s in &screens {
        g.look_in(*s, *s)
    }
    g.out
}

/// Adds the links suggested and, on a page without one, a flow, as one step. Answers how many links came,
/// and whether a flow did.
pub fn link_screens(d: &mut Doc, page: usize, size: &dyn Fn(Id) -> Option<(f32, f32)>) -> (usize, bool) {
    let found = suggested(d, page, size);
    let linked = !found.is_empty() || in_order(d, page).iter().any(|s| !links::links(d, *s).is_empty());
    let start = first_screen(d, page).filter(|_| linked && flows(d, page).is_empty());
    if found.is_empty() && start.is_none() {
        return (0, false);
    }
    d.begin("Link screens");
    for (from, to) in &found {
        let to = id_of(d, *to);
        model::write(d, *from, &[Reaction::to(&to)])
    }
    if let Some(s) = start {
        add_flow(d, page, s)
    }
    d.commit();
    (found.len(), start.is_some())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Three screens in a row: Home, Login and Pricing.
    pub(crate) fn site() -> Doc {
        page(concat!(
            r#"<div data-kalka-id="home" data-kalka-name="Accueil"><nav data-kalka-id="nav"><a data-kalka-id="b" style="background: red"><span data-kalka-id="t">Se connecter →</span></a>"#,
            r#"<span data-kalka-id="p">Voir les tarifs</span></nav><h1 data-kalka-id="h">Pricing</h1></div>"#,
            r#"<div data-kalka-id="login" data-kalka-name="App – Login page"><div data-kalka-id="logo" data-kalka-name="Logo"></div></div>"#,
            r#"<div data-kalka-id="pricing" data-kalka-name="Pricing"></div>"#
        ))
    }
    pub(crate) fn page(html: &str) -> Doc {
        let mut d = Doc::new();
        let (body, _) = d.read_page(&format!("<body>{html}</body>"));
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
        for (i, k) in d.layers(body).collect::<Vec<_>>().into_iter().enumerate() {
            d.read_place(k, i as f32 * 500.0, 0.0)
        }
        d.start_history();
        d
    }
    pub(crate) fn at(d: &Doc, id: &str) -> Id {
        d.by_kalka_id(id).unwrap()
    }

    #[test]
    fn words_that_name_a_screen_lead_there_and_logos_lead_home() {
        let mut d = site();
        let small = |_| Some((100.0, 40.0));
        assert_eq!(link_screens(&mut d, 0, &small), (3, true));
        let goes = |d: &Doc, id| model::read(d, at(d, id)).first().map(|r| r.actions[0].to.clone());
        assert_eq!(goes(&d, "b").as_deref(), Some("login"));
        assert_eq!(goes(&d, "p").as_deref(), Some("pricing"));
        assert_eq!(goes(&d, "logo").as_deref(), Some("home"));
        assert_eq!(goes(&d, "h"), None);
        assert_eq!(flows(&d, 0).iter().map(|f| (f.at, f.name.as_str())).collect::<Vec<_>>(), [(at(&d, "home"), "Flow 1")]);
        assert_eq!(links::links(&d, at(&d, "home")).len(), 2);
        assert_eq!(link_screens(&mut d, 0, &small), (0, false));
        d.undo();
        assert!(flows(&d, 0).is_empty());
        assert_eq!(goes(&d, "b"), None)
    }

    #[test]
    fn flows_stay_in_the_order_they_were_made() {
        let mut d = page(&"<div></div>".repeat(40));
        let all = links::screens(&d, 0);
        for s in all.iter().rev() {
            add_flow(&mut d, 0, *s)
        }
        assert_eq!(flows(&d, 0).iter().map(|f| f.at).collect::<Vec<_>>(), all.iter().rev().copied().collect::<Vec<_>>());
        assert!(d.attr(all[39], name::KALKA_PROPS).contains(r#""position":"O""#))
    }

    #[test]
    fn the_web_follows_what_changes() {
        let mut d = site();
        let mut w = links::Web::default();
        assert!(w.follow(&d, 0) && w.links.is_empty() && !w.follow(&d, 0));
        let (b, login) = (at(&d, "b"), at(&d, "login"));
        model::write(&mut d, b, &[Reaction::to("login")]);
        assert!(w.follow(&d, 0));
        assert_eq!((w.links.len(), w.links[0].from, w.links[0].to), (1, b, login));
        d.set_style(b, "color", "red");
        assert!(!w.follow(&d, 0));
        d.remove(login);
        assert!(w.follow(&d, 0) && w.links.is_empty());
        d.undo();
        assert!(w.follow(&d, 0) && w.links.len() == 1)
    }

    #[test]
    fn layers_that_share_a_name_are_numbered() {
        let d = site();
        let (h, l) = (at(&d, "home"), at(&d, "login"));
        assert_eq!(links::names(&d, &[h, h, l]), ["Accueil (1)", "Accueil (2)", "App – Login page"])
    }
}
