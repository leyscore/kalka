//! Japanese broken by word groups (`word-break: auto-phrase`): ICU's BudouX model, in `phrase.txt`.
use std::collections::HashMap;
use std::sync::OnceLock;
use unicode_script::{Script, UnicodeScript};

struct Model {
    /// Per feature (six single letters, three pairs, four triplets), the weight of each sequence
    w: Vec<HashMap<[char; 3], i32>>,
    base: i32,
}
fn model() -> &'static Model {
    static M: OnceLock<Model> = OnceLock::new();
    M.get_or_init(|| {
        let mut sum = 0;
        let w = include_str!("phrase.txt")
            .lines()
            .map(|l| {
                let mut p = l.split(' ');
                let mut h = HashMap::new();
                while let (Some(k), Some(v)) = (p.next(), p.next()) {
                    let v = v.parse().unwrap_or(0);
                    sum += v;
                    let mut c = ['\0'; 3];
                    c.iter_mut().zip(k.chars()).for_each(|(d, s)| *d = s);
                    h.insert(c, v);
                }
                h
            })
            .collect();
        Model { w, base: -sum / 2 }
    })
}
fn cj(c: char) -> bool {
    matches!(c.script(), Script::Han | Script::Hiragana | Script::Katakana) || matches!(c, '\u{30fc}' | '\u{ff70}' | '\u{ff9e}' | '\u{ff9f}')
}
/// Before each character: break between two groups, break inside a group, or nothing to say.
pub fn breaks(t: &[char]) -> Vec<Option<bool>> {
    use unicode_properties::{GeneralCategory as G, UnicodeGeneralCategory};
    let mut o = vec![None; t.len() + 1];
    let m = model();
    let mut a = 0;
    while a < t.len() {
        if !cj(t[a]) {
            a += 1;
            continue;
        }
        let z = (a..t.len()).find(|i| !cj(t[*i])).unwrap_or(t.len());
        let r = &t[a..z];
        let at = |i: isize, n: usize| -> Option<[char; 3]> {
            let mut c = ['\0'; 3];
            for (k, d) in c.iter_mut().enumerate().take(n) {
                *d = *r.get(usize::try_from(i + k as isize).ok()?)?
            }
            Some(c)
        };
        for i in 1..r.len() {
            let i = i as isize;
            let mut s = m.base;
            for (k, (d, n)) in [(-3, 1), (-2, 1), (-1, 1), (0, 1), (1, 1), (2, 1), (-2, 2), (-1, 2), (0, 2), (-3, 3), (-2, 3), (-1, 3), (0, 3)].into_iter().enumerate() {
                s += at(i + d, n).and_then(|c| m.w[k].get(&c)).copied().unwrap_or(0)
            }
            o[a + i as usize] = Some(s > 0)
        }
        if a > 0 {
            o[a] = Some(matches!(t[a - 1].general_category(), G::ConnectorPunctuation | G::DashPunctuation | G::ClosePunctuation | G::FinalPunctuation | G::OtherPunctuation) || t[a - 1].is_whitespace())
        }
        if z < t.len() {
            o[z] = Some(t[z].is_alphabetic() || matches!(t[z].general_category(), G::DecimalNumber | G::InitialPunctuation | G::OpenPunctuation) || t[z].is_whitespace())
        }
        a = z
    }
    o
}
