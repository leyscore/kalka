// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The words of `examples.txt`, by what they are and by language.
use std::collections::HashMap;
use std::sync::OnceLock;

type Lines = Vec<[&'static str; 9]>;

pub(crate) fn all(of: &str) -> &'static [[&'static str; 9]] {
    static ALL: OnceLock<HashMap<&'static str, Lines>> = OnceLock::new();
    let read = || {
        let mut out: HashMap<&str, Lines> = HashMap::new();
        let mut now = "";
        for l in include_str!("../examples.txt").lines().filter(|l| !l.is_empty() && !l.starts_with("# ")) {
            if let Some(name) = l.strip_prefix('[') {
                now = name.trim_end_matches(']')
            } else {
                let mut all = [""; 9];
                all.iter_mut().zip(l.split(" | ")).for_each(|(a, b)| *a = b);
                out.entry(now).or_default().push(all)
            }
        }
        out
    };
    ALL.get_or_init(read).get(of).map_or(&[], |v| v)
}

/// Someone, and their name in the letters of an address.
#[derive(Clone, Copy)]
pub(crate) struct Person {
    pub name: &'static str,
    latin: &'static str,
}
impl Person {
    pub fn read(s: &'static str) -> Person {
        let (name, latin) = s.split_once('=').unwrap_or((s, s));
        Person { name, latin }
    }
    /// `lea.marchetti`
    pub fn address(self) -> String {
        self.latin.split_whitespace().map(plain).collect::<Vec<_>>().join(".")
    }
    pub fn handle(self) -> String {
        let mut words = self.latin.split_whitespace().map(plain);
        let first = words.next().unwrap_or_default();
        first + &words.next().unwrap_or_default().chars().take(3).collect::<String>()
    }
}

/// Small letters and digits alone, without their accents.
pub(crate) fn plain(s: &str) -> String {
    s.chars().flat_map(char::to_lowercase).flat_map(|c| bare(c).chars().collect::<Vec<_>>()).filter(char::is_ascii_alphanumeric).collect()
}
fn bare(c: char) -> String {
    const MARKED: [(&str, &str); 14] = [("a", "àáâãäåāăą"), ("ae", "æ"), ("c", "çćĉċč"), ("d", "ďđ"), ("e", "èéêëēĕėęě"), ("g", "ĝğġģ"), ("i", "ìíîïĩīĭįı"), ("l", "łĺľ"), ("n", "ñńņň"), ("o", "òóôõöøōŏő"), ("s", "śŝşš"), ("ss", "ß"), ("u", "ùúûüũūŭůű"), ("z", "źżž")];
    MARKED.iter().find(|m| m.1.contains(c)).map_or_else(|| c.to_string(), |m| m.0.into())
}

/// The language a design is written in: that of its letters, else of its small words, else `other`.
pub(crate) fn language<'a>(texts: impl Iterator<Item = &'a str>, other: usize) -> usize {
    const SMALL: [(usize, &str); 6] = [
        (0, " the and for with you your our is of to in on from "),
        (1, " der die das und für mit sie ihr ihre ist von zu auf ein eine "),
        (2, " el los las del y para con usted su una es en por tu "),
        (3, " le les des du et pour avec vous votre une est sur dans nos "),
        (4, " il gli di e per con tuo una è su nel della sono che "),
        (6, " i w z na dla się jest nie to od po twój "),
    ];
    let (mut kana, mut han, mut cyrillic, mut met) = (0, 0, 0, [0; 9]);
    for s in texts.filter(|s| !s.to_lowercase().contains("dolor sit")) {
        for c in s.chars() {
            match c {
                'ぁ'..='ヿ' => kana += 1,
                '一'..='鿿' => han += 1,
                'А'..='я' => cyrillic += 1,
                _ => {}
            }
        }
        for w in s.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()) {
            let w = format!(" {} ", w.to_lowercase());
            SMALL.iter().filter(|l| l.1.contains(&w)).for_each(|l| met[l.0] += 1)
        }
    }
    if kana > 0 {
        return 5;
    }
    if han > 1 {
        return 8;
    }
    if cyrillic > 3 {
        return 7;
    }
    let best = met.iter().copied().max().unwrap_or(0);
    // As many of two: the one of the interface, when it is one of them.
    if best == 0 || met[other] == best { other } else { met.iter().position(|n| *n == best).unwrap_or(other) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_line_is_said_in_every_language() {
        for of in ["person", "long person", "short person", "company", "city", "job", "status", "product", "article", "item", "review", "about", "ago"] {
            assert!(!all(of).is_empty(), "{of}");
            for l in all(of) {
                assert!(l.iter().all(|w| !w.trim().is_empty() && !w.contains('|')), "{l:?}")
            }
        }
        for l in all("person").iter().chain(all("long person")).chain(all("short person")) {
            for p in l.map(Person::read) {
                let a = p.address();
                assert!(a.len() > 3 && a.split('.').all(|w| !w.is_empty()), "{} is {a:?}", p.name)
            }
        }
    }
    #[test]
    fn a_design_says_its_language() {
        let of = |s: &str| ["en", "de", "es", "fr", "it", "ja", "pl", "ru", "zh"][language([s].into_iter(), 1)];
        assert_eq!([of("Pay for your order"), of("Payer pour votre commande"), of("注文を支払う"), of("支付订单"), of("Оплатить заказ"), of("Zapłać i idź do domu"), of("$49")], ["en", "fr", "ja", "zh", "ru", "pl", "de"])
    }
}
