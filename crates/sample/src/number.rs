// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Numbers, written the way a design writes its own.

/// The first number of a text: where it is in it, and how it is written.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Number {
    pub from: usize,
    pub to: usize,
    pub value: f64,
    pub decimals: usize,
    point: char,
    /// Between thousands; nothing where the design puts nothing.
    group: Option<char>,
}

pub(crate) fn is_space(c: char) -> bool {
    c.is_whitespace()
}

impl Number {
    pub fn find(s: &str) -> Option<Number> {
        let from = s.find(|c: char| c.is_ascii_digit())?;
        let mut to = from;
        for (i, c) in s[from..].char_indices() {
            if c.is_ascii_digit() {
                to = from + i + 1
            } else if !matches!(c, '.' | ',' | '\'' | '’') && !is_space(c) || !s[from + i + c.len_utf8()..].starts_with(|c: char| c.is_ascii_digit()) {
                break;
            }
        }
        let said = &s[from..to];
        let marks: Vec<(usize, char)> = said.char_indices().filter(|c| !c.1.is_ascii_digit()).collect();
        // What is after the last point or comma are cents when they are not three, or when the mark before it is another.
        let last = marks.last().copied().filter(|(i, c)| {
            let after = said.len() - i - 1;
            matches!(c, '.' | ',') && (after != 3 || said[..*i] == *"0" || marks.len() > 1 && marks[marks.len() - 2].1 != *c)
        });
        let whole = last.map_or(said.len(), |l| l.0);
        let decimals = last.map_or(0, |l| said.len() - l.0 - 1);
        let figures: String = said.chars().filter(char::is_ascii_digit).collect();
        let point = last.map_or('.', |l| l.1);
        let seen = marks.iter().find(|m| m.0 < whole).map(|m| m.1);
        // A small number does not say what it puts between thousands: what goes with its point.
        let group = seen.or(match (whole > 3, point, last.is_some()) {
            (true, ..) => None,
            (_, ',', _) => Some('\u{202f}'),
            _ => Some(','),
        });
        Some(Number { from, to, value: figures.parse::<f64>().ok()? / 10f64.powi(decimals as i32), decimals, point, group })
    }
    pub fn write(&self, value: f64) -> String {
        let s = format!("{:.*}", self.decimals, value.abs());
        let (whole, part) = s.split_once('.').unwrap_or((&s, ""));
        let mut out = String::new();
        for (i, c) in whole.chars().enumerate() {
            if let Some(g) = self.group.filter(|_| i > 0 && (whole.len() - i).is_multiple_of(3)) {
                out.push(g)
            }
            out.push(c)
        }
        if !part.is_empty() {
            out.push(self.point);
            out.push_str(part)
        }
        out
    }
    /// The text with this in the number's place.
    pub fn put(&self, text: &str, to: &str) -> String {
        format!("{}{to}{}", &text[..self.from], &text[self.to..])
    }
    pub fn say(&self, text: &str, value: f64) -> String {
        self.put(text, &self.write(value))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_is_written_as_the_design_does() {
        for (s, value, big) in [
            ("$1,290.00", 1290.0, "$12,499.50"),
            ("1 290 €", 1290.0, "12 500 €"),
            ("49,90 €", 49.9, "12\u{202f}499,50 €"),
            ("1.290,00 €", 1290.0, "12.499,50 €"),
            ("CHF 1'290.–", 1290.0, "CHF 12'500.–"),
            ("4.8/5", 4.8, "12,499.5/5"),
            ("1,204", 1204.0, "12,500"),
            ("1290 likes", 1290.0, "12500 likes"),
            ("0.125", 0.125, "12,499.500"),
            ("12, 13", 12.0, "12,500, 13"),
        ] {
            let n = Number::find(s).unwrap();
            assert_eq!((n.value, n.say(s, 12499.5).as_str()), (value, big), "{s}")
        }
        assert_eq!(Number::find("none"), None)
    }
}
