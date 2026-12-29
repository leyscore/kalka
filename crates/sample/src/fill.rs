// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Examples in the place of what a design says.
use crate::day;
use crate::dice::Dice;
use crate::examples::{self, Person, all, plain};
use crate::kind::{Kind, clock, is_short, kind_of};
use crate::number::Number;
use crate::slots::{Slot, Slots, is_locked};
use kalka_doc::{Doc, Id, name};
use std::collections::HashMap;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Scenario {
    /// Names, prices and days one believes.
    Realistic,
    /// What breaks a layout: very long, very short, nothing at all and very many, in turn.
    Hard,
    /// The first visit: no item yet, and counts at zero.
    Empty,
    /// An account long in use: large counts.
    Loaded,
}

#[derive(Clone, Copy, Debug)]
pub struct By {
    pub scenario: Scenario,
    /// The same one gives the same examples.
    pub seed: u64,
    /// The language of the interface, for a design that does not say its own: en, de, es, fr, it, ja, pl, ru, zh.
    pub language: usize,
    /// Days since 1970: examples are of the weeks before.
    pub today: i64,
}

/// What a hard case shows, each in turn.
#[derive(Clone, Copy, PartialEq)]
enum Turn {
    Plain,
    Long,
    Short,
    Many,
}
#[derive(Clone, Copy, PartialEq)]
enum Theme {
    Product,
    Article,
    Review,
    Any,
}

struct Writer {
    by: By,
    language: usize,
    dice: Dice,
    /// Where each list of words begins this time.
    from: HashMap<&'static str, usize>,
    /// The first price of each record, for the one struck beside it.
    prices: HashMap<usize, (f64, f64)>,
}

impl Writer {
    fn new(by: By, language: usize) -> Writer {
        let mut dice = Dice(by.seed);
        let from = ["person", "company", "city", "job", "status", "product", "article", "item", "review", "about"].map(|of| (of, dice.below(all(of).len()))).into();
        Writer { by, language, dice, from, prices: HashMap::new() }
    }
    fn turn(&self, record: usize) -> Turn {
        if self.by.scenario != Scenario::Hard {
            return Turn::Plain;
        }
        [Turn::Long, Turn::Short, Turn::Many][record % 3]
    }
    /// Each record has its own, until there are more records than words.
    fn pick(&self, of: &'static str, at: usize) -> &'static str {
        let all = all(of);
        all[(self.from.get(of).copied().unwrap_or(0) + at) % all.len()][self.language]
    }
    fn person(&self, s: &Slot, nth: usize) -> Person {
        Person::read(match self.turn(s.record) {
            Turn::Long => self.pick("long person", 0),
            Turn::Short => self.pick("short person", 0),
            _ => self.pick("person", s.record + nth * 5),
        })
    }
    fn near(&mut self, n: f64, by: f64) -> f64 {
        let (n, by) = if n > 0.0 { (n, by) } else { (20.0, 1.5) };
        n * self.dice.between(1.0 / by, by)
    }
    fn figures(&mut self, s: &str) -> String {
        // The first ones say which country or which series.
        let kept = if s.starts_with('+') { 3 } else { 1 };
        let mut met = 0;
        s.chars()
            .map(|c| {
                met += c.is_ascii_digit() as usize;
                if c.is_ascii_digit() && met > kept { (b'0' + self.dice.below(10) as u8) as char } else { c }
            })
            .collect()
    }

    /// The `nth` of its kind in its record.
    fn write(&mut self, s: &Slot, k: Kind, nth: usize, theme: Theme) -> Option<String> {
        let (text, turn, at) = (s.text.as_str(), self.turn(s.record), s.record + nth * 5);
        // A word that waits, such as `Price`, does not show how to write one.
        let like = |usual: &'static str| if text.contains(|c: char| c.is_ascii_digit()) { text.to_string() } else { usual.to_string() };
        Some(match k {
            Kind::Person => self.person(s, nth).name.into(),
            Kind::Email => format!("{}@example.com", self.person(s, nth).address()),
            Kind::Username => format!("@{}", self.person(s, nth).handle()),
            Kind::Phone => self.figures(&like(["+1 555 010 4477", "+49 30 5550 1234", "+34 600 123 456", "+33 6 12 34 56 78", "+39 320 123 4567", "+81 90 1234 5678", "+48 600 123 456", "+7 900 123 45 67", "+86 138 1234 5678"][self.language])),
            Kind::Code => self.figures(text),
            Kind::Url => {
                let host = plain(self.pick("company", at)) + ".example";
                if text.contains("://") { format!("https://{host}") } else { host }
            }
            Kind::Company if turn == Turn::Long => format!("{} International Holdings", self.pick("company", at)),
            Kind::Company => self.pick("company", at).into(),
            Kind::Job => self.pick("job", at).into(),
            Kind::City if turn == Turn::Long => "Llanfairpwllgwyngyll".into(),
            Kind::City => self.pick("city", at).into(),
            Kind::Status => self.pick("status", at).into(),
            Kind::Price => {
                let text = like(["$49.00", "49,00 €", "49,00 €", "49,00 €", "49,00 €", "¥4900", "49,00 zł", "4900 ₽", "¥49"][self.language]);
                let n = Number::find(&text)?;
                let new = match (turn, self.prices.get(&s.record).copied()) {
                    (Turn::Short, _) => 0.0,
                    (Turn::Many, _) => 12_499.99,
                    // The old price stays above the new one, by as much.
                    (_, Some((was, now))) if was > 0.0 => now * n.value / was,
                    _ => self.near(n.value, 1.8),
                };
                let new = if n.decimals > 0 && turn != Turn::Short && (n.value.fract() - 0.99).abs() < 0.005 { new.ceil() - 0.01 } else if n.decimals > 0 && n.value.fract() > 0.0 && turn != Turn::Short { new.floor() + n.value.fract() } else { nice(new) };
                self.prices.entry(s.record).or_insert((n.value, new));
                n.say(&text, new)
            }
            Kind::Percent => {
                let n = Number::find(text)?;
                let new = self.near(n.value, 2.2);
                n.say(text, if n.value <= 100.0 { new.min(98.0) } else { new })
            }
            Kind::Rating => {
                let n = Number::find(text)?;
                let most = if text.replace(' ', "").ends_with("/10") { 10.0 } else { 5.0 };
                n.say(text, if turn == Turn::Short { 0.0 } else { self.dice.between(0.74, 1.0) * most })
            }
            Kind::Stars => {
                let (full, blank) = (if text.contains('⭐') { '⭐' } else { '★' }, text.contains('☆') || text.chars().count() == 5);
                let n = if turn == Turn::Short { 1 } else { 3 + self.dice.below(3) };
                (0..5).filter_map(|i| if i < n { Some(full) } else { (blank && full == '★').then_some('☆') }).collect()
            }
            Kind::Time => {
                let low = text.to_lowercase();
                let (h, mark, _, end) = clock(&low)?;
                let (hour, minute) = (7 + self.dice.below(12), self.dice.below(12) * 5);
                let two = h.len() > 1 && end.is_empty();
                let shown = if end.is_empty() { hour } else { (hour + 11) % 12 + 1 };
                let head = if two { format!("{shown:02}") } else { shown.to_string() };
                let end = if end.is_empty() { "" } else { &text[text.len() - end.len()..] };
                let half = if hour < 12 { end.replace('p', "a").replace('P', "A") } else { end.replace('a', "p").replace('A', "P") };
                let gap = if !end.is_empty() && text[..text.len() - end.len()].ends_with(char::is_whitespace) { " " } else { "" };
                format!("{head}{mark}{minute:02}{gap}{half}")
            }
            Kind::Ago if is_short(text) => {
                let n = Number::find(text)?;
                n.put(text, &(1 + self.dice.below(if text.contains("min") { 55 } else { 6 })).to_string())
            }
            Kind::Ago => {
                let all = all("ago");
                let said = all[(s.record + nth) % all.len()][self.language];
                let mut c = said.chars();
                if text.starts_with(char::is_uppercase) { c.next()?.to_uppercase().collect::<String>() + c.as_str() } else { said.into() }
            }
            Kind::Date => {
                let text = like(["Dec 3, 2025", "03.12.2025", "03/12/2025", "03/12/2025", "03/12/2025", "2025年12月3日", "03.12.2025", "03.12.2025", "2025年12月3日"][self.language]);
                day::write(&text, self.by.today - (self.dice.below(9) + s.record * 6 + nth) as i64, self.language)
            }
            Kind::Count => {
                let n = Number::find(text)?;
                let rest = text[n.to..].trim_start();
                let is_cut = rest.starts_with(['k', 'K', 'm', 'M', '万', '+']);
                match turn {
                    Turn::Short => n.say(text, 0.0),
                    Turn::Long if is_cut => n.say(text, 999.0),
                    Turn::Long => n.put(text, "999+"),
                    Turn::Many if !is_cut => n.say(text, 1_284_907.0),
                    // A badge holds two digits.
                    _ if self.by.scenario == Scenario::Loaded && n.value < 100.0 && text.trim().chars().all(|c| c.is_ascii_digit()) => "99+".into(),
                    _ if self.by.scenario == Scenario::Loaded && !is_cut => n.say(text, (self.near(n.value, 2.2) * 25.0).round().max(100.0)),
                    _ => {
                        let new = self.near(n.value, 2.2);
                        n.say(text, if n.decimals > 0 { new } else { new.round().max(1.0) })
                    }
                }
            }
            Kind::Title => {
                let of = match theme {
                    Theme::Product => "product",
                    Theme::Article => "article",
                    _ => "item",
                };
                let said = self.pick(of, at);
                match turn {
                    Turn::Long => format!("{said}, {}, {}", self.pick(of, at + 1), self.pick(of, at + 2)),
                    Turn::Short => said.split_whitespace().next().unwrap_or(said).trim_end_matches(',').into(),
                    _ => said.into(),
                }
            }
            Kind::About | Kind::Review => {
                let of = if k == Kind::Review || theme == Theme::Review { "review" } else { "about" };
                let said = self.pick(of, at);
                match turn {
                    Turn::Long => [said, self.pick(of, at + 1), self.pick(of, at + 2)].join(if matches!(self.language, 5 | 8) { "" } else { " " }),
                    Turn::Short => said.split_inclusive(['.', '。', ',', '，', '、', ':', '：']).next().unwrap_or(said).trim_end_matches([',', '，', '、', ':', '：']).into(),
                    _ => said.into(),
                }
            }
        })
    }
}
/// A round price: 47 of 50, 1 290 of 1 287.
fn nice(v: f64) -> f64 {
    let step = 10f64.powi((v.max(1.0).log10().floor() as i32 - 1).max(0));
    (v / step).round() * step
}

/// What filling changes: the words of layers, and the items it hides.
fn plan(d: &Doc, picked: &[Id], by: By) -> (Vec<(Id, String)>, Vec<Id>) {
    let all = Slots::of(d, picked);
    if by.scenario == Scenario::Empty {
        let lists: Vec<Id> = all.items.iter().map(|i| i.id).filter(|i| !picked.contains(i)).collect();
        let zero = |s: &Slot| Some((s.id, Number::find(&s.text)?.put(&s.text, "0")));
        let counts = all.all.iter().filter(|s| s.kind == Some(Kind::Count) && s.item.is_none_or(|i| picked.contains(&all.items[i].id)));
        return (counts.filter_map(zero).collect(), lists);
    }
    let mut themes = vec![(false, false, false, false); all.items.len()];
    for s in &all.all {
        if let (Some(i), Some(k)) = (s.item, s.kind) {
            let t = &mut themes[i];
            t.0 |= k == Kind::Price;
            t.1 |= matches!(k, Kind::Rating | Kind::Stars);
            t.2 |= k == Kind::Person;
            t.3 |= matches!(k, Kind::Date | Kind::Ago)
        }
    }
    let theme = |s: &Slot| match s.item.map(|i| themes[i]) {
        Some((true, ..)) => Theme::Product,
        Some((_, true, true, _)) => Theme::Review,
        Some((.., true)) => Theme::Article,
        _ => Theme::Any,
    };
    let mut w = Writer::new(by, examples::language(all.all.iter().map(|s| s.text.as_str()), by.language));
    let mut met: HashMap<(usize, Kind), usize> = HashMap::new();
    let mut out = vec![];
    for s in &all.all {
        let Some(k) = s.kind else { continue };
        let nth = met.entry((s.record, k)).or_default();
        let new = w.write(s, k, *nth, theme(s));
        *nth += 1;
        out.extend(new.filter(|n| *n != s.text).map(|n| (s.id, n)))
    }
    (out, vec![])
}

/// Puts examples in these layers, in one step of undo. Gives how many layers changed.
pub fn fill(d: &mut Doc, picked: &[Id], by: By) -> usize {
    let (words, away) = plan(d, picked, by);
    let words: Vec<_> = words.into_iter().filter(|w| !is_locked(d, w.0)).collect();
    let away: Vec<_> = away.into_iter().filter(|i| !is_locked(d, *i)).collect();
    if words.is_empty() && away.is_empty() {
        return 0;
    }
    d.begin("Fill with examples");
    for (id, s) in &words {
        d.set_words(*id, s)
    }
    for id in &away {
        d.set_attr(*id, name::HIDDEN, "")
    }
    d.commit();
    words.len() + away.len()
}

/// A text of the person's data, written the way the design writes it: `49` in the place of `$29.00` is `$49.00`.
pub(crate) fn dressed(value: &str, text: &str, name: &str, language: usize) -> String {
    let v = value.trim();
    match kind_of(text, name) {
        Some(k) if k.is_number() => match (v.parse::<f64>().ok().filter(|v| v.is_finite()), Number::find(text)) {
            (Some(x), Some(n)) => n.put(text, &format!("{}{}", if x < 0.0 { "-" } else { "" }, keep(&n, x))),
            _ => v.into(),
        },
        Some(Kind::Date) if text.contains(|c: char| c.is_ascii_digit()) => day::read(v).map_or(v.into(), |d| day::write(text, d, language)),
        _ => v.into(),
    }
}
/// No figure of the data is lost: `12.5` where the design says `29` stays `12.5`.
fn keep(n: &Number, x: f64) -> String {
    if n.decimals == 0 && x.fract() != 0.0 { x.abs().to_string() } else { n.write(x) }
}
