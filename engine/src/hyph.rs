//! Automatic hyphenation: where a word can break, with Chromium's rules.
//! English: tex-hyphen patterns (src/hyph/), applied with Liang's method. Other languages: `hypher`.
use std::collections::HashMap;
use std::sync::OnceLock;

/// Patterns of a language: letters → values between them, and words already split.
struct Pats {
    p: HashMap<Vec<char>, Vec<u8>>,
    long: usize,
    known: HashMap<String, Vec<usize>>,
}
fn load(t: &str) -> Pats {
    let mut l = t.lines().filter(|l| !l.starts_with('%'));
    let mut o = Pats { p: HashMap::new(), long: 0, known: HashMap::new() };
    for w in l.next().unwrap_or("").split_whitespace() {
        let (mut k, mut v) = (vec![], vec![0u8]);
        for c in w.chars() {
            if let Some(d) = c.to_digit(10) {
                *v.last_mut().unwrap() = d as u8
            } else {
                k.push(c);
                v.push(0)
            }
        }
        o.long = o.long.max(k.len());
        o.p.insert(k, v);
    }
    for w in l.next().unwrap_or("").split_whitespace() {
        let mut at = 0;
        let mut cuts = vec![];
        for s in w.split('-') {
            at += s.chars().count();
            cuts.push(at)
        }
        cuts.pop();
        o.known.insert(w.replace('-', ""), cuts);
    }
    o
}
impl Pats {
    fn cuts(&self, w: &str) -> Vec<usize> {
        if let Some(c) = self.known.get(w) {
            return c.clone();
        }
        let t: Vec<char> = std::iter::once('.').chain(w.chars()).chain(['.']).collect();
        let mut v = vec![0u8; t.len() + 1];
        for i in 0..t.len() {
            for j in i + 1..=t.len().min(i + self.long) {
                if let Some(q) = self.p.get(&t[i..j]) {
                    for (k, x) in q.iter().enumerate() {
                        v[i + k] = v[i + k].max(*x)
                    }
                }
            }
        }
        (1..t.len() - 2).filter(|i| v[i + 1] % 2 == 1).collect()
    }
}
/// Known letters of each language, besides a to z: a word that contains another one does not break.
fn extra(l: &str) -> Option<&'static str> {
    Some(match l {
        "af" => "äèêëîïôöûü'’",
        "da" => "åæø",
        "de" => "ßàáâäçèéêëíïñóôöü",
        "es" => "áéíñóú",
        "et" => "äõöüšž",
        "fr" => "àâçèéêîïôûœ'’",
        "gl" => "áéíïñóú",
        "hr" => "ćčđšž",
        "hu" => "áäéíóöúüőű",
        "it" => "'’",
        "la" => "æœ",
        "lt" => "ąčėęįšūųž",
        "nb" | "no" | "nn" => "åæèéêòóôø",
        "nl" => "äçèéêëîïñöûü",
        "pt" => "áâãçéêíóôõú",
        "sl" => "čšž",
        "sq" => "çë'’",
        "tk" => "äçöüýňşž",
        _ => return None,
    })
}
/// Allowed breaks of a word, in characters from its start. `min`: letters to keep before and after.
pub fn cuts(word: &[char], lang: &str, min: (usize, usize)) -> Vec<usize> {
    static US: OnceLock<Pats> = OnceLock::new();
    static GB: OnceLock<Pats> = OnceLock::new();
    let lang = lang.to_ascii_lowercase();
    let (l, region) = lang.split_once('-').unwrap_or((&lang, ""));
    let b = l.as_bytes();
    // Chromium has no patterns for these languages
    if b.len() != 2 || matches!(l, "ca" | "fi" | "is" | "ku" | "pl" | "sa" | "sr" | "tr") {
        return vec![];
    }
    let w: String = word.iter().flat_map(|c| c.to_lowercase().take(1)).collect();
    // At least two letters before and three after
    let (lo, hi) = (min.0.max(2), min.1.max(3));
    let all = if l == "en" {
        // In English, a word that starts with a capital does not break
        if word[0].is_uppercase() || !w.bytes().all(|c| c.is_ascii_lowercase()) {
            return vec![];
        }
        if matches!(region, "" | "us") { US.get_or_init(|| load(include_str!("hyph/en-us.txt"))) } else { GB.get_or_init(|| load(include_str!("hyph/en-gb.txt"))) }.cuts(&w)
    } else {
        let Some(h) = hypher::Lang::from_iso([b[0], b[1]]) else { return vec![] };
        if extra(l).is_some_and(|x| w.chars().any(|c| !c.is_ascii_lowercase() && !x.contains(c))) {
            return vec![];
        }
        if w.chars().any(|c| !(c.is_alphabetic() || crate::inline::joins(c))) && extra(l).is_none() && !matches!(l, "be" | "el" | "uk") {
            return vec![];
        }
        let mut at = 0;
        let mut o: Vec<usize> = hypher::hyphenate_bounded(&w, h, 1, 1)
            .map(|s| {
                at += s.chars().count();
                at
            })
            .collect();
        o.pop();
        o
    };
    all.into_iter().filter(|i| *i >= lo && i + hi <= word.len()).collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn like_chromium() {
        let h = |w: &str, l: &str| {
            let c: Vec<char> = w.chars().collect();
            let k = cuts(&c, l, (2, 2));
            c.iter().enumerate().flat_map(|(i, c)| k.contains(&i).then_some('-').into_iter().chain([*c])).collect::<String>()
        };
        for (w, l) in [("ex-tra-or-di-nary", "en"), ("never", "en"), ("Harvester", "en-US"), ("hy-draul-ics", "en-GB"), ("Ver-ant-wor-tung", "de"), ("uni-ver-sité", "fr"), ("università", "it"), ("Co-sti-tu-zione", "it"), ("l’ex-tra-or-di-naire", "fr"), ("don’t", "en"), ("uniwersytet", "pl")] {
            assert_eq!(h(&w.replace('-', ""), l), w)
        }
    }
}
