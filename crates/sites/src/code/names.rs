// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a page of code is called: its address, with the accents that an address cannot say but that its site writes.

use super::files::Files;
use std::collections::HashMap;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

/// The most words one part of an address is looked for with.
const LONG: usize = 8;

fn bare(s: &str) -> String {
    s.to_lowercase().replace('œ', "oe").replace('æ', "ae").replace('ß', "ss").nfd().filter(|c| !is_combining_mark(*c)).collect()
}
fn parts(address: &str) -> impl Iterator<Item = String> + '_ {
    address.split('/').filter(|p| !p.is_empty()).map(|p| p.replace(['-', '_'], " "))
}

/// The parts of addresses that the site writes with accents, by how the address has them.
#[derive(Default)]
pub struct Names(HashMap<String, Option<String>>);
impl Names {
    pub fn read<'a>(files: &Files, addresses: impl Iterator<Item = &'a str>) -> Names {
        let mut all: HashMap<String, Option<String>> = addresses.flat_map(parts).map(|p| (p.to_lowercase(), None)).collect();
        for f in files.all.values().filter(|f| !f.text.is_ascii()) {
            for line in f.text.lines().filter(|l| !l.is_ascii()) {
                look(line, &mut all)
            }
        }
        Names(all)
    }
    /// `/blog/a-propos/` is « Blog / À propos »; nothing for the first page.
    pub fn of(&self, address: &str) -> String {
        let one = |p: String| {
            let p = self.0.get(&p.to_lowercase()).cloned().flatten().unwrap_or(p);
            let mut l = p.chars();
            l.next().map_or_else(String::new, |c| c.to_uppercase().chain(l).collect())
        };
        parts(address).map(one).collect::<Vec<_>>().join(" / ")
    }
}
/// The first way each is written with accents, among words that only a space or an apostrophe parts.
fn look(line: &str, all: &mut HashMap<String, Option<String>>) {
    let mut runs: Vec<Vec<(usize, usize)>> = vec![vec![]];
    let mut at = None;
    let mut last = 0;
    for (i, c) in line.char_indices().chain([(line.len(), '\n')]) {
        match (c.is_alphanumeric() || is_combining_mark(c), at) {
            (true, None) => {
                if !matches!(&line[last..i], " " | "'" | "’") {
                    runs.push(vec![])
                }
                at = Some(i)
            }
            (false, Some(from)) => {
                runs.last_mut().unwrap().push((from, i));
                (at, last) = (None, i)
            }
            _ => {}
        }
    }
    for run in runs {
        for i in 0..run.len() {
            for j in i..run.len().min(i + LONG) {
                let said = &line[run[i].0..run[j].1];
                if !said.is_ascii()
                    && let Some(to @ None) = all.get_mut(&bare(said).replace(['\'', '’'], " "))
                {
                    *to = Some(said.nfc().collect())
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_gets_its_accents_back() {
        let mut all: HashMap<String, Option<String>> = ["a propos", "l equipe", "contact", "marche", "nos oeuvres"].map(|p| (p.to_string(), None)).into();
        look("<a href=\"/a-propos\">À propos</a> <b>L’équipe</b> marché-noir <i>Nos œuvres</i> à propos", &mut all);
        let n = Names(all);
        assert_eq!(n.of("/a-propos/"), "À propos");
        assert_eq!(n.of("/l-equipe/contact"), "L’équipe / Contact");
        assert_eq!((n.of("/nos_oeuvres"), n.of("/marche"), n.of("/")), ("Nos œuvres".into(), "Marché".into(), String::new()));
    }
}
