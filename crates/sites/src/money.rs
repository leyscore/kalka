// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Prices, and how a design writes them.

/// An amount in the smallest coin of its currency.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Money {
    pub coins: i64,
    /// How many of its figures are after the point: 2 for euros, 0 for yens.
    pub decimals: u8,
    /// Three letters, or empty when the shop does not say.
    pub currency: String,
}

/// Those a person knows by a sign. The others are written by their letters.
const SIGNS: &[(&str, &str)] = &[
    ("USD", "$"), ("EUR", "€"), ("GBP", "£"), ("JPY", "¥"), ("CNY", "¥"), ("INR", "₹"), ("KRW", "₩"), ("BRL", "R$"), ("CAD", "CA$"), ("AUD", "A$"), ("NZD", "NZ$"), ("MXN", "MX$"), ("PLN", "zł"), ("RUB", "₽"),
    ("TRY", "₺"), ("UAH", "₴"), ("VND", "₫"), ("ILS", "₪"), ("PHP", "₱"), ("NGN", "₦"),
];
/// Written after the amount, with a comma, unless a design does otherwise.
const AFTER: &[&str] = &["EUR", "PLN", "RUB", "UAH", "SEK", "NOK", "DKK", "CZK", "HUF", "RON", "BGN", "VND"];

/// How the prices of a design are written.
#[derive(Clone, Copy)]
struct Way {
    after: bool,
    comma: bool,
    space: bool,
    /// `29` and not `29.00` when there is nothing after the point.
    short: bool,
    code: bool,
}

impl Money {
    /// From `1234.5`, as services write amounts.
    pub fn read(amount: &str, currency: &str) -> Option<Money> {
        let s = amount.trim();
        let (whole, part) = s.split_once('.').unwrap_or((s, ""));
        if whole.is_empty() || !(whole.chars().chain(part.chars())).all(|c| c.is_ascii_digit()) {
            return None;
        }
        let decimals = usual(currency);
        // More figures than its coins have are fractions of a coin: `1.500` dollars.
        let part: String = part.chars().chain(std::iter::repeat('0')).take(decimals as usize).collect();
        Some(Money { coins: format!("{whole}{part}").parse().ok()?, decimals, currency: letters(currency) })
    }
    pub fn of_coins(coins: i64, decimals: u8, currency: &str) -> Money {
        Money { coins, decimals: decimals.min(6), currency: letters(currency) }
    }
    /// Written as `like` is in the design, `$1,290.00` or `1 290 €`; as its currency usually is when
    /// `like` is no price. The amount and the currency are always those of the shop.
    pub fn shown(&self, like: &str) -> String {
        let way = way(like).unwrap_or_else(|| {
            let after = AFTER.contains(&self.currency.as_str());
            Way { after, comma: after, space: after, short: false, code: false }
        });
        let unit = 10i64.pow(self.decimals as u32);
        let (whole, part) = ((self.coins / unit).to_string(), (self.coins % unit).abs());
        let mut out = String::new();
        for (i, c) in whole.chars().enumerate() {
            if i > 0 && (whole.len() - i) % 3 == 0 && whole.len() > 3 && c.is_ascii_digit() {
                out.push(if way.comma { '\u{202f}' } else { ',' })
            }
            out.push(c)
        }
        if self.decimals > 0 && !(way.short && part == 0) {
            out.push(if way.comma { ',' } else { '.' });
            out.push_str(&format!("{part:0w$}", w = self.decimals as usize))
        }
        if self.currency.is_empty() {
            return out;
        }
        let sign = SIGNS.iter().find(|s| s.0 == self.currency && !way.code).map(|s| s.1);
        // Letters never touch figures.
        let gap = if way.space || sign.is_none() { "\u{a0}" } else { "" };
        let sign = sign.unwrap_or(&self.currency);
        if way.after { format!("{out}{gap}{sign}") } else { format!("{sign}{gap}{out}") }
    }
}
fn letters(currency: &str) -> String {
    let c = currency.trim().to_ascii_uppercase();
    if c.len() == 3 && c.chars().all(|c| c.is_ascii_uppercase()) { c } else { String::new() }
}
fn usual(currency: &str) -> u8 {
    match letters(currency).as_str() {
        "JPY" | "KRW" | "VND" | "CLP" | "ISK" | "XOF" | "XAF" | "PYG" | "UGX" | "RWF" => 0,
        "KWD" | "BHD" | "OMR" | "JOD" | "TND" => 3,
        _ => 2,
    }
}
fn is_sign(c: char) -> bool {
    "$€£¥₹₩₽₺₴₫₪₱₦".contains(c)
}
/// The sign or the letters of a currency in some words, and the figures beside it.
fn parts(words: &str) -> Option<(usize, std::ops::Range<usize>, bool)> {
    let s = words.trim_start_matches(|c: char| c.is_whitespace());
    let skipped = words.len() - s.len();
    let first = s.find(|c: char| c.is_ascii_digit())?;
    let last = s.rfind(|c: char| c.is_ascii_digit())? + 1;
    let code = SIGNS.iter().map(|s| s.0).chain(["CHF", "SEK", "NOK", "DKK", "CZK", "HUF", "RON", "AED", "SAR", "ZAR", "XOF", "XAF", "MAD", "SGD", "HKD", "zł", "kr"]);
    let sign = s.char_indices().find(|c| is_sign(c.1)).map(|c| (c.0, false));
    let at = sign.or_else(|| code.filter_map(|c| s.find(c)).min().map(|i| (i, !s[i..].starts_with("zł"))))?;
    Some((at.0 + skipped, first + skipped..last + skipped, at.1))
}
/// Whether these words are a price and nothing else: `$29`, `From 29,00 €`, `€29/mo`.
pub fn is_price(words: &str) -> bool {
    let w = words.trim();
    w.chars().count() <= 24 && parts(w).is_some_and(|(_, r, _)| w[r].chars().all(|c| c.is_ascii_digit() || c.is_whitespace() || ".,'\u{202f}\u{a0}".contains(c)))
}
fn way(like: &str) -> Option<Way> {
    if !is_price(like) {
        return None;
    }
    let (sign, r, code) = parts(like)?;
    let figures = &like[r.clone()];
    // What stands before the last two figures is the point, before three it cuts thousands.
    let point = figures.rfind(['.', ',']).filter(|i| figures.len() - i - 1 <= 2);
    let thousands = figures.find(|c: char| !c.is_ascii_digit()).filter(|i| Some(*i) != point);
    let comma = match (point, thousands) {
        (Some(i), _) => figures[i..].starts_with(','),
        (None, Some(i)) => !figures[i..].starts_with([',', '\'']),
        (None, None) => sign >= r.end && !code,
    };
    let after = sign >= r.end;
    let between = if after { &like[r.end..sign] } else { &like[sign..r.start] };
    Some(Way { after, comma, space: between.contains(char::is_whitespace), short: point.is_none(), code })
}

/// The amount in some words, as services write it: `1234.50` for `1 234,50 €`. Nothing for no words: no price.
pub fn amount(words: &str) -> Option<String> {
    let w = words.trim();
    if w.is_empty() {
        return Some(String::new());
    }
    let r = w.find(|c: char| c.is_ascii_digit())?..w.rfind(|c: char| c.is_ascii_digit())? + 1;
    let figures = &w[r.clone()];
    let around = w[..r.start].contains('-') || !figures.chars().all(|c| c.is_ascii_digit() || c.is_whitespace() || ".,'\u{202f}\u{a0}".contains(c));
    let point = figures.rfind(['.', ',']).filter(|i| figures.len() - i - 1 <= 2);
    let whole: String = figures[..point.unwrap_or(figures.len())].chars().filter(char::is_ascii_digit).collect();
    let part = point.map_or("", |i| &figures[i + 1..]);
    (!around && !whole.is_empty()).then(|| if part.is_empty() { whole } else { format!("{whole}.{part}") })
}

/// Whether these words say this price, whatever stands around it: `Sale price $1,234.50 USD`.
pub(crate) fn says(words: &str, m: &Money) -> bool {
    words.len() < 60 && amount(words).filter(|a| !a.is_empty()).and_then(|a| Money::read(&a, &m.currency)).is_some_and(|p| p.coins == m.coins)
}

/// The words of a design with this price in the place of theirs: `From $29` keeps its `From`.
pub fn instead(words: &str, m: &Money) -> String {
    let Some((sign, r, code)) = parts(words).filter(|_| is_price(words)) else { return m.shown(words) };
    let wide = if code { 3 } else { words[sign..].chars().next().map_or(0, char::len_utf8) };
    // `CA$` and `R$` have letters before their sign.
    let before = if code { sign } else { words[..sign].trim_end_matches(|c: char| c.is_ascii_uppercase()).len() };
    let wide = if words[sign..].starts_with("zł") { "zł".len() } else { wide };
    let (from, to) = (before.min(r.start), (sign + wide).max(r.end));
    format!("{}{}{}", &words[..from], m.shown(words), words.get(to..).unwrap_or(""))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_price_is_written_as_the_design_writes_them() {
        let m = |a, c| Money::read(a, c).unwrap();
        let of = |a, c, like| instead(like, &m(a, c)).replace(['\u{a0}', '\u{202f}'], "_");
        assert_eq!(of("52.95", "USD", "$29.00"), "$52.95");
        assert_eq!(of("52.00", "USD", "$29"), "$52");
        assert_eq!(of("52.50", "USD", "$29"), "$52.50");
        assert_eq!(of("1290", "EUR", "29,00 €"), "1_290,00_€");
        assert_eq!(of("1290", "EUR", "From $29"), "From €1,290");
        assert_eq!(of("9", "GBP", "€19/mo"), "£9/mo");
        assert_eq!(of("9.5", "EUR", "19.00 USD"), "9.50_EUR");
        assert_eq!(of("1500", "JPY", "$29.00"), "¥1,500");
        assert_eq!(of("12", "CHF", "$29.00"), "CHF_12.00");
        assert_eq!(of("12", "BRL", "CA$29.00"), "R$12.00");
        // No currency said: none is made up.
        assert_eq!(of("52.95", "", "$29.00"), "52.95");
        assert_eq!(of("52.95", "EUR", "Price"), "52,95_€");
        assert_eq!(of("1052.95", "USD", ""), "$1,052.95");
    }
    #[test]
    fn an_amount_is_read_however_one_types_it() {
        for (typed, is) in [("1\u{202f}234,50 €", "1234.50"), ("$1,234", "1234"), ("19.9", "19.9"), ("CHF 1'200.00", "1200.00"), ("", "")] {
            assert_eq!(amount(typed).as_deref(), Some(is), "{typed}")
        }
        for typed in ["free", "-5 €", "5 to 9", "1e9x9"] {
            assert_eq!(amount(typed), None, "{typed}")
        }
    }
    #[test]
    fn prices_are_told_from_other_words() {
        for yes in ["$29", "29 €", "€1.290,00", "CHF 120", "From $29", "$ 1,290.00", "29 zł", "1 290 €"] {
            assert!(is_price(yes), "{yes}")
        }
        for no in ["", "29", "Save", "4.8 (120)", "Win $500 in our autumn raffle now", "€", "$5 to $9"] {
            assert!(!is_price(no), "{no}")
        }
        assert_eq!((Money::read("1.505", "USD").unwrap().coins, Money::read("-1", "USD"), Money::read("1e9", "USD")), (150, None, None));
        assert_eq!(Money::read("99999999999999999999", "USD"), None);
    }
}
