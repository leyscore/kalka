// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Simple orders said aloud, in English and in French, understood without any model: "this button bigger, in blue",
//! "non, l'autre". The words come while they are said, so what is understood may change with the next one. What holds
//! a single word that is not known is not for here: it is not half done, a model has it whole.

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Button,
    Title,
    Text,
    Image,
    Card,
    Icon,
    Menu,
    Field,
    Link,
    Section,
    Screen,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Side {
    Left,
    Middle,
    Right,
}
#[derive(Clone, PartialEq, Debug)]
pub enum Act {
    /// This many times as large.
    Scale(f32),
    /// `#rrggbb`.
    Color(String),
    Round(bool),
    Bold,
    Align(Side),
    Write(String),
    Duplicate,
    Hide,
    Delete,
    /// Only shown.
    Show,
}
impl Act {
    /// It is said before what it is about: one waits a little more for that.
    fn is_verb(&self) -> bool {
        matches!(self, Act::Delete | Act::Duplicate | Act::Hide | Act::Show | Act::Write(_))
    }
}
/// What is meant.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Which {
    pub kind: Option<Kind>,
    /// Words of its name or of its text.
    pub names: Vec<String>,
    /// "This one": what the person points at.
    pub this: bool,
    pub other: bool,
}
impl Which {
    fn is_some(&self) -> bool {
        self.kind.is_some() || !self.names.is_empty() || self.this || self.other
    }
}
#[derive(Clone, PartialEq, Debug)]
pub enum Order {
    /// To `None`: what the last order was about, else what is selected.
    Do(Option<Which>, Act),
    /// "No": the last one is taken back, and done to another one if that is said.
    No(Option<Which>),
    Undo,
    Redo,
    Again,
    /// Stops listening.
    Stop,
}
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Heard {
    pub orders: Vec<Order>,
    /// The last that was named: one can go there already.
    pub about: Option<Which>,
    /// Its last words may change what is meant: they are waited for longer.
    pub open: bool,
    /// Not for here. `Some(true)`: only its last word is not known, which may not be whole yet.
    pub unknown: Option<bool>,
    /// It begins with "wait" or "stop": who works stops at once, whatever comes next.
    pub halts: bool,
}

#[derive(Clone, Debug, PartialEq)]
enum W {
    Fill,
    And,
    This,
    Other,
    No,
    Kind(Kind),
    Grow,
    Shrink,
    /// Said before what it is about.
    Enlarge,
    Reduce,
    Little,
    Much,
    Color(&'static str),
    Dark,
    Light,
    Say(Act),
    Write,
    Undo,
    Redo,
    Again,
    Stop,
    Halt,
}

/// Words are written here without accents, and as `split` cuts them.
fn table() -> &'static [(Vec<&'static str>, W)] {
    static TABLE: std::sync::OnceLock<Vec<(Vec<&'static str>, W)>> = std::sync::OnceLock::new();
    TABLE.get_or_init(|| {
        use W::*;
        let all: Vec<(&'static str, W)> = vec![
            ("the|a|an|it|its|make|put|set|turn|change|to|in|please|and make it|color|colour|now|ok|okay|so|then please|pebble|of|be|should be|can you|could you|i want|um|uh|well|for me|just|size|here", Fill),
            ("le|la|les|l|un|une|mets|met|mais|mai|mettre|en|passe|rends|rend|fais|fait|s il te plait|stp|de|du|d|des|couleur|maintenant|alors|voila|bon|euh|tu peux|peux tu|je veux|donc|moi|a|au|sur|taille|soit", Fill),
            ("and|then|et|puis|ensuite|and then|et puis", And),
            ("this|this one|that one|that|ce|cet|cette|ca|celui ci|celui la|celle ci|celle la|cela", This),
            ("other|other one|the other one|autre|l autre", Other),
            ("no|nope|not this one|not that one|not this|not that|non|pas celui la|pas celui ci|pas celle la|pas celle ci|pas ca|pas lui", No),
            ("button|bouton", Kind(self::Kind::Button)),
            ("title|heading|headline|titre", Kind(self::Kind::Title)),
            ("text|paragraph|texte|paragraphe|phrase", Kind(self::Kind::Text)),
            ("image|picture|photo", Kind(self::Kind::Image)),
            ("card|carte", Kind(self::Kind::Card)),
            ("icon|icone|logo", Kind(self::Kind::Icon)),
            ("menu|nav|navigation|bar|barre", Kind(self::Kind::Menu)),
            ("field|input|champ", Kind(self::Kind::Field)),
            ("link|lien", Kind(self::Kind::Link)),
            ("section|bloc|block", Kind(self::Kind::Section)),
            ("screen|page|frame|ecran|cadre", Kind(self::Kind::Screen)),
            ("bigger|larger|plus grand|plus grande|plus gros|plus grosse", Grow),
            ("smaller|plus petit|plus petite", Shrink),
            ("enlarge|agrandis|agrandi|agrandir|grossis|grossir|grandis", Enlarge),
            ("shrink|reduce|reduis|reduit|reduire|retrecis", Reduce),
            ("a bit|a little|a little bit|slightly|un peu|legerement|un petit peu", Little),
            ("much|a lot|way|beaucoup|bien|nettement", Much),
            ("dark|darker|fonce|foncee|sombre", Dark),
            ("light|lighter|clair|claire", Light),
            ("bold|bolder|gras|en gras", Say(Act::Bold)),
            ("rounder|rounded|more rounded|more round|plus rond|plus ronde|plus arrondi|plus arrondie|arrondi|arrondis|arrondie", Say(Act::Round(true))),
            ("less rounded|less round|square corners|square|moins rond|moins ronde|moins arrondi|moins arrondie|carre|coins carres", Say(Act::Round(false))),
            ("left|align left|to the left|a gauche|aligne a gauche|gauche", Say(Act::Align(Side::Left))),
            ("center|centre|centered|align center|in the middle|centrer|au centre|aligne au centre|au milieu", Say(Act::Align(Side::Middle))),
            ("right|align right|to the right|a droite|aligne a droite|droite", Say(Act::Align(Side::Right))),
            ("duplicate|copy|duplique|dupliquer|copie", Say(Act::Duplicate)),
            ("hide|cache|cacher|masque", Say(Act::Hide)),
            ("delete|remove|supprime|supprimer|enleve|efface|retire", Say(Act::Delete)),
            ("show|show me|zoom on|zoom|zoom in on|go to|montre|montre moi|va sur|va au|zoome sur|zoome", Say(Act::Show)),
            ("write|ecris|ecrit", Write),
            ("undo|undo that|annule|annuler|reviens en arriere", Undo),
            ("redo|retablis|refais", Redo),
            ("again|more|encore", Again),
            ("stop listening|that s all|c est tout|arrete d ecouter|c est fini|arrete de m ecouter|n ecoute plus", Stop),
            ("stop|wait|hold on|wait a second|wait a minute|attends|attend|attendez|arrete|arrete toi|arretez|stoppe|pause|une seconde|attends une seconde", Halt),
            ("blue|bleu|bleue", Color("#2563eb")),
            ("red|rouge", Color("#dc2626")),
            ("green|vert|verte", Color("#16a34a")),
            ("yellow|jaune", Color("#facc15")),
            ("orange", Color("#f97316")),
            ("purple|violet|violette", Color("#7c3aed")),
            ("pink|rose", Color("#ec4899")),
            ("turquoise|teal", Color("#14b8a6")),
            ("brown|marron|brun|brune", Color("#92400e")),
            ("beige", Color("#f1e7d3")),
            ("black|noir|noire", Color("#111111")),
            ("white|blanc|blanche", Color("#ffffff")),
            ("gray|grey|gris|grise", Color("#6b7280")),
        ];
        let mut out: Vec<(Vec<&'static str>, W)> = all.into_iter().flat_map(|(s, w)| s.split('|').map(move |p| (p.split(' ').collect(), w.clone())).collect::<Vec<_>>()).collect();
        // The longest first.
        out.sort_by_key(|p| std::cmp::Reverse(p.0.len()));
        out
    })
}

/// A word without its accents and its capitals.
fn plain(s: &str) -> String {
    s.chars().flat_map(char::to_lowercase).fold(String::new(), |mut o, c| {
        let c = match c {
            'à' | 'â' | 'ä' | 'á' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' | 'í' => 'i',
            'ô' | 'ö' | 'ó' => 'o',
            'ù' | 'û' | 'ü' | 'ú' => 'u',
            'ç' => 'c',
            'œ' => {
                o.push('o');
                'e'
            }
            c => c,
        };
        o.push(c);
        o
    })
}
/// The words of a text as they are compared, each with the place of the written word it is in.
fn split(s: &str) -> Vec<(String, usize)> {
    let mut out = vec![];
    for (i, w) in s.split_whitespace().enumerate() {
        out.extend(w.split(|c: char| !c.is_alphanumeric()).filter(|p| !p.is_empty()).map(|p| (plain(p), i)))
    }
    out
}
/// The words by which a layer may be named.
pub fn words_of(s: &str) -> impl Iterator<Item = String> {
    split(s).into_iter().map(|w| w.0).filter(|w| w.chars().count() > 2)
}
/// A colour nearer to black or to white.
fn toward(c: &str, to: u32, k: f32) -> String {
    let n = u32::from_str_radix(&c[1..], 16).unwrap_or(0);
    let of = |i: u32| {
        let v = (n >> (i * 8) & 255) as f32;
        (v + (to as f32 - v) * k).round() as u32
    };
    format!("#{:02x}{:02x}{:02x}", of(2), of(1), of(0))
}

/// What was answered to someone who asks for leave.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Leave {
    Yes,
    /// For the rest of the conversation too.
    Always,
    No,
}
/// Only words that say it and nothing else: leave is never guessed.
pub fn leave(said: &str) -> Option<Leave> {
    let mut words: Vec<String> = split(said).into_iter().map(|w| w.0).collect();
    // Said around it, by habit.
    let around = |w: &String| matches!(w.as_str(), "pebble" | "euh" | "um" | "uh" | "merci" | "please" | "stp" | "thanks" | "alors" | "bon" | "well");
    words.retain(|w| !around(w));
    // "Oui, oui."
    words.dedup();
    match words.join(" ").as_str() {
        "oui" | "ouais" | "oui vas y" | "vas y" | "ok" | "okay" | "ok vas y" | "d accord" | "oui d accord" | "autorise" | "oui autorise" | "j autorise" | "oui j autorise" | "je t autorise" | "oui je t autorise" | "accepte" | "j accepte" | "oui j accepte" | "c est bon" | "oui c est bon" | "oui tu peux" | "tu peux" | "yes" | "yeah" | "yep" | "sure" | "go ahead" | "yes go ahead" | "allow" | "allow it" | "yes allow it" | "i allow it" | "yes you can" | "you can" => Some(Leave::Yes),
        "toujours" | "oui toujours" | "autorise toujours" | "toujours autoriser" | "oui a chaque fois" | "oui pour toute la conversation" | "pour toute la conversation" | "autorise pour toute la conversation" | "oui autorise pour toute la conversation" | "oui a tout" | "autorise tout" | "always" | "yes always" | "always allow" | "allow always" | "yes for this chat" | "allow for this chat" | "yes to all" | "allow all" => Some(Leave::Always),
        "non" | "non merci" | "refuse" | "je refuse" | "non je refuse" | "n autorise pas" | "je n autorise pas" | "pas d accord" | "surtout pas" | "non surtout pas" | "no" | "nope" | "deny" | "do not allow" | "don t allow" | "don t allow it" | "do not allow it" | "no don t" => Some(Leave::No),
        _ => None,
    }
}

/// One part of what is said: something, and what is to be done with it.
#[derive(Default)]
struct Part {
    about: Option<Which>,
    /// Orders that wait for what they are about, or were about it.
    acts: Vec<Act>,
}

/// What is said, by now. `is_name`: a layer in sight has this word in its name.
pub fn hear(said: &str, is_name: &dyn Fn(&str) -> bool) -> Heard {
    let words = split(said);
    let mut all: Vec<W> = vec![];
    let mut names: Vec<(usize, String)> = vec![];
    let mut i = 0;
    let mut write = None;
    while i < words.len() {
        let is = |p: &[&str]| words.len() >= i + p.len() && p.iter().zip(&words[i..]).all(|(a, b)| *a == b.0);
        if let Some((p, w)) = table().iter().find(|e| is(&e.0)) {
            i += p.len();
            if *w == W::Write {
                // All that follows is what is to be written, as it was said.
                let from = words.get(i - 1).map_or(0, |w| w.1 + 1);
                write = Some(said.split_whitespace().skip(from).collect::<Vec<_>>().join(" "));
                break;
            }
            all.push(w.clone())
        } else if is_name(&words[i].0) {
            names.push((all.len(), words[i].0.clone()));
            all.push(W::Fill);
            i += 1
        } else {
            return Heard { unknown: Some(i + 1 == words.len()), halts: all.first() == Some(&W::Halt), ..part_of(&all, &names) };
        }
    }
    let mut heard = part_of(&all, &names);
    heard.halts = all.first() == Some(&W::Halt);
    if let Some(s) = write {
        let s = s.trim_matches(|c: char| c.is_whitespace() || "\"“”«»:.".contains(c)).to_string();
        // Where it goes is said too: that is more than an order.
        if split(&s).iter().any(|w| matches!(w.0.as_str(), "dans" | "sur" | "in" | "on" | "under" | "sous")) {
            heard.unknown = Some(false)
        } else if !s.is_empty() {
            let mut c = s.chars();
            let s = c.next().map_or(String::new(), |f| f.to_uppercase().chain(c).collect());
            heard.orders.push(Order::Do(heard.about.clone(), Act::Write(s)))
        }
        heard.open = true
    }
    heard
}
fn part_of(all: &[W], names: &[(usize, String)]) -> Heard {
    let (mut out, mut part, mut amount, mut no) = (Heard::default(), Part::default(), 1.0_f32, false);
    let mut last: Option<Which> = None;
    fn close(out: &mut Heard, part: &mut Part, last: &mut Option<Which>, no: &mut bool) {
        let p = std::mem::take(part);
        if p.about.is_some() {
            last.clone_from(&p.about)
        }
        if std::mem::take(no) {
            out.orders.push(Order::No(p.about.clone()))
        }
        out.orders.extend(p.acts.into_iter().map(|a| Order::Do(p.about.clone().or(last.clone()), a)))
    }
    let mut i = 0;
    while i < all.len() {
        // What is meant: words that stand together.
        let named = |i: usize| names.iter().filter(move |n| n.0 == i).map(|n| n.1.clone());
        let is_which = |i: usize| matches!(all[i], W::This | W::Other | W::Kind(_)) || named(i).next().is_some();
        if is_which(i) {
            let mut w = Which::default();
            let mut kinds = 0;
            while i < all.len() && (is_which(i) || all[i] == W::Fill && w.is_some() && w.kind.is_none() && w.names.is_empty() && i + 1 < all.len()) {
                match &all[i] {
                    W::This => w.this = true,
                    W::Other => w.other = true,
                    W::Kind(k) => (w.kind, kinds) = (Some(*k), kinds + 1),
                    _ => {}
                }
                w.names.extend(named(i));
                i += 1
            }
            // "The title of the card" says more than one thing.
            let doubled = kinds > 1 || part.about.is_some() && part.acts.is_empty() && !no;
            if doubled {
                out.unknown = Some(false);
                return out;
            }
            // "This" may be followed by what it is.
            out.open = i == all.len() && w.kind.is_none() && w.names.is_empty() && !w.other;
            if part.about.is_some() {
                close(&mut out, &mut part, &mut last, &mut no)
            }
            part.about = Some(w.clone());
            out.about = Some(w);
            continue;
        }
        out.open = false;
        let act = |part: &mut Part, out: &mut Heard, last: &mut Option<Which>, no: &mut bool, a: Act, verb: bool| {
            if verb && (part.about.is_some() || !part.acts.is_empty()) {
                close(out, part, last, no)
            }
            out.open = verb;
            part.acts.push(a)
        };
        let scale = |up: bool, amount: f32| {
            let k = 1.0 + 0.25 * amount;
            Act::Scale(if up { k } else { 1.0 / k })
        };
        match &all[i] {
            W::Little => amount = 0.4,
            W::Much => amount = 2.4,
            W::Grow | W::Enlarge => act(&mut part, &mut out, &mut last, &mut no, scale(true, std::mem::replace(&mut amount, 1.0)), all[i] == W::Enlarge),
            W::Shrink | W::Reduce => act(&mut part, &mut out, &mut last, &mut no, scale(false, std::mem::replace(&mut amount, 1.0)), all[i] == W::Reduce),
            W::Color(c) => {
                let shade = match all.get(i + 1) {
                    Some(W::Dark) => 1,
                    Some(W::Light) => 2,
                    _ => match i.checked_sub(1).map(|b| &all[b]) {
                        Some(W::Dark) => 1,
                        Some(W::Light) => 2,
                        _ => 0,
                    },
                };
                let c = match shade {
                    1 => toward(c, 0, 0.35),
                    2 => toward(c, 255, 0.45),
                    _ => (*c).into(),
                };
                act(&mut part, &mut out, &mut last, &mut no, Act::Color(c), false)
            }
            W::Dark | W::Light => {
                let beside = |j: Option<usize>| j.and_then(|j| all.get(j)).is_some_and(|w| matches!(w, W::Color(_)));
                // "Darker" alone: from which colour is for a model.
                if !beside(i.checked_sub(1)) && !beside(Some(i + 1)) {
                    out.unknown = Some(i + 1 == all.len());
                    return out;
                }
            }
            W::Say(a) => act(&mut part, &mut out, &mut last, &mut no, a.clone(), a.is_verb()),
            W::And => close(&mut out, &mut part, &mut last, &mut no),
            W::No => {
                if part.about.is_some() || !part.acts.is_empty() {
                    close(&mut out, &mut part, &mut last, &mut no)
                }
                (no, out.open) = (true, true)
            }
            W::Undo | W::Redo | W::Stop | W::Again => {
                let more = all[i] == W::Again && all[i + 1..].iter().any(|w| matches!(w, W::Grow | W::Shrink | W::Say(_)));
                if !more {
                    close(&mut out, &mut part, &mut last, &mut no);
                    out.open = all[i] == W::Again;
                    out.orders.push(match all[i] {
                        W::Undo => Order::Undo,
                        W::Redo => Order::Redo,
                        W::Again => Order::Again,
                        _ => Order::Stop,
                    })
                }
            }
            _ => {}
        }
        i += 1
    }
    close(&mut out, &mut part, &mut last, &mut no);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(s: &str) -> Heard {
        hear(s, &|w| ["acheter", "hero", "timbres"].contains(&w))
    }
    fn this(k: Kind) -> Option<Which> {
        Some(Which { kind: Some(k), this: true, ..Which::default() })
    }
    fn the(k: Kind) -> Option<Which> {
        Some(Which { kind: Some(k), ..Which::default() })
    }
    const BLUE: &str = "#2563eb";

    #[test]
    fn each_word_adds_to_what_is_understood() {
        assert_eq!(of("Ce").about, Some(Which { this: true, ..Which::default() }));
        assert!(of("Ce").open && of("Ce").orders.is_empty());
        assert_eq!((of("Ce bouton").about, of("Ce bouton").orders.len()), (this(Kind::Button), 0));
        // "Plus" is not whole.
        assert_eq!(of("Ce bouton, plus").unknown, Some(true));
        assert_eq!(of("Ce bouton, plus").about, this(Kind::Button));
        assert_eq!(of("Ce bouton, plus grand").orders, [Order::Do(this(Kind::Button), Act::Scale(1.25))]);
        assert_eq!(of("Ce bouton, plus grand, en bleu.").orders, [Order::Do(this(Kind::Button), Act::Scale(1.25)), Order::Do(this(Kind::Button), Act::Color(BLUE.into()))]);
        assert_eq!(of("Make this button bigger and blue").orders, of("Ce bouton plus grand et bleu").orders);
    }
    #[test]
    fn an_order_finds_what_it_is_about() {
        let both = [Order::Do(the(Kind::Title), Act::Color("#dc2626".into())), Order::Do(the(Kind::Button), Act::Color(BLUE.into()))];
        assert_eq!(of("mets le titre en rouge et le bouton en bleu").orders, both);
        // "Mets" is often heard as "mais".
        assert_eq!(of("Mais le titre en rouge et le bouton en bleu.").orders, both);
        assert_eq!(of("le titre en rouge, le bouton en bleu").orders, both);
        assert_eq!(of("Agrandis ce bouton, supprime le titre").orders, [Order::Do(this(Kind::Button), Act::Scale(1.25)), Order::Do(the(Kind::Title), Act::Delete)]);
        assert_eq!(of("this button, delete it").orders, [Order::Do(this(Kind::Button), Act::Delete)]);
        assert_eq!(of("un peu plus petit").orders, [Order::Do(None, Act::Scale(1.0 / 1.1))]);
        assert_eq!(of("le bouton Acheter en gras").orders, [Order::Do(Some(Which { kind: Some(Kind::Button), names: vec!["acheter".into()], ..Which::default() }), Act::Bold)]);
        assert_eq!(of("en bleu foncé").orders, [Order::Do(None, Act::Color("#184099".into()))]);
        assert_eq!(of("encore plus grand").orders, [Order::Do(None, Act::Scale(1.25))]);
        assert_eq!(of("ce titre à gauche").orders, [Order::Do(this(Kind::Title), Act::Align(Side::Left))])
    }
    #[test]
    fn no_goes_to_the_other_one() {
        let other = Some(Which { other: true, ..Which::default() });
        assert_eq!(of("Non").orders, [Order::No(None)]);
        assert!(of("Non").open);
        for s in ["Non, l'autre", "Non, l’autre.", "No, the other one", "pas celui-là, l'autre", "non pas celui-là l'autre"] {
            assert_eq!(of(s).orders, [Order::No(other.clone())], "{s}")
        }
        assert_eq!(of("ce bouton en bleu, non, l'autre").orders, [Order::Do(this(Kind::Button), Act::Color(BLUE.into())), Order::No(other)]);
        assert_eq!(["Oui.", "Euh, oui, oui", "Oui, pour toute la conversation.", "Non !", "I allow it"].map(leave), [Some(Leave::Yes), Some(Leave::Yes), Some(Leave::Always), Some(Leave::No), Some(Leave::Yes)]);
        assert_eq!(["oui mais pas celui-là", "je dis oui à la mariée", "ok non", "en bleu", ""].map(leave), [None; 5]);
        // "Wait" is for who works, and what follows it is heard as before.
        assert!(of("attends").halts && of("Stop.").halts && of("attends, plutôt mercredi").halts && of("wait, make it wider than the page").halts);
        assert_eq!((of("attends").orders, of("attends").unknown, of("attends, annule").orders), (vec![], None, vec![Order::Undo]));
        assert!(!of("arrête d'écouter").halts && !of("annule").halts && !of("ce bouton attends").halts);
        assert_eq!(of("stop listening").orders, vec![Order::Stop]);
        assert_eq!((of("annule").orders, of("encore").orders, of("c'est tout").orders), (vec![Order::Undo], vec![Order::Again], vec![Order::Stop]))
    }
    /// Nothing is half understood: what holds something else is for a model, and so is what must not be done.
    #[test]
    fn the_rest_is_for_a_model() {
        for s in ["mets ce bouton dans le style des timbres", "ne supprime pas ce bouton", "don't delete this", "make the button blue like the title", "dessine une page", "le titre du bouton en bleu", "écris bonjour dans le titre", "plus foncé que ça"] {
            let h = of(s);
            assert_eq!(h.unknown, Some(false), "{s}: {h:?}")
        }
        // Nothing was understood before the word that forbids.
        assert!(of("ne supprime pas ce bouton").orders.is_empty() && of("don't delete this").orders.is_empty())
    }
    #[test]
    fn what_is_to_be_written_is_as_it_was_said() {
        assert_eq!(of("ce bouton, écris « voir la Collection »").orders, [Order::Do(this(Kind::Button), Act::Write("Voir la Collection".into()))]);
        assert!(of("ce bouton, écris").orders.is_empty() && of("ce bouton, écris").open)
    }
}
