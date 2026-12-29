// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Days, written the way a design writes its own: only its figures and its month change.
use crate::number::Number;

/// The names of the months, a row for each way to say them; those that end with a point when they are cut.
const MONTHS: [(usize, bool, &str); 14] = [
    (0, false, "january february march april may june july august september october november december"),
    (0, false, "jan feb mar apr may jun jul aug sep oct nov dec"),
    (1, false, "januar februar märz april mai juni juli august september oktober november dezember"),
    (1, true, "jan feb märz apr mai juni juli aug sept okt nov dez"),
    (2, false, "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre"),
    (2, false, "ene feb mar abr may jun jul ago sept oct nov dic"),
    (3, false, "janvier février mars avril mai juin juillet août septembre octobre novembre décembre"),
    (3, true, "janv févr mars avr mai juin juil août sept oct nov déc"),
    (4, false, "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre"),
    (4, false, "gen feb mar apr mag giu lug ago set ott nov dic"),
    (6, false, "stycznia lutego marca kwietnia maja czerwca lipca sierpnia września października listopada grudnia"),
    (6, false, "sty lut mar kwi maj cze lip sie wrz paź lis gru"),
    (7, false, "января февраля марта апреля мая июня июля августа сентября октября ноября декабря"),
    (7, true, "янв февр мар апр мая июн июл авг сент окт нояб дек"),
];

/// Year, month and day of a number of days since 1970, by eras of 400 years that begin on a 1st of March.
pub(crate) fn date(day: i64) -> (i64, usize, i64) {
    let z = day + 719_468;
    let era = z.div_euclid(146_097);
    let n = z.rem_euclid(146_097);
    let y = (n - n / 1460 + n / 36_524 - n / 146_096) / 365;
    let left = n - (365 * y + y / 4 - y / 100);
    let m = (5 * left + 2) / 153;
    let month = if m < 10 { m + 3 } else { m - 9 };
    (y + era * 400 + (month <= 2) as i64, month as usize, left - (153 * m + 2) / 5 + 1)
}
/// The day of `2026-12-16`, alone or before an hour.
pub(crate) fn read(s: &str) -> Option<i64> {
    let (head, rest) = s.trim().split_at_checked(10)?;
    if !(rest.is_empty() || rest.starts_with(['T', ' '])) || head.as_bytes()[4] != b'-' || head.as_bytes()[7] != b'-' {
        return None;
    }
    let n = |r: std::ops::Range<usize>| head.get(r).filter(|s| s.bytes().all(|b| b.is_ascii_digit()))?.parse::<i64>().ok();
    let (y, m, d) = (n(0..4)?, n(5..7)?, n(8..10)?);
    let from_march = (m + 9) % 12;
    let year = y - (m <= 2) as i64;
    let day = year * 365 + year.div_euclid(4) - year.div_euclid(100) + year.div_euclid(400) + (153 * from_march + 2) / 5 + d - 1 - 719_468;
    (date(day) == (y, m as usize, d)).then_some(day)
}

/// The words and the runs of figures of a text, and where they are.
fn parts(s: &str) -> Vec<(usize, &str)> {
    let mut out: Vec<(usize, &str)> = vec![];
    let sort = |c: char| if c.is_ascii_digit() { 1 } else if c.is_alphabetic() { 2 } else { 0 };
    let mut from = 0;
    for (i, c) in s.char_indices() {
        let next = s[i + c.len_utf8()..].chars().next().map_or(0, sort);
        if next != sort(c) {
            if sort(c) > 0 {
                out.push((from, &s[from..i + c.len_utf8()]))
            }
            from = i + c.len_utf8()
        }
    }
    out
}
fn month(word: &str, language: usize) -> Option<(usize, usize)> {
    let low = word.to_lowercase();
    let mut all = MONTHS.iter().enumerate().filter_map(|(i, r)| Some((i, r.2.split(' ').position(|m| m == low || low == "sept" && m == "sep")?)));
    all.clone().find(|(i, _)| MONTHS[*i].0 == language).or_else(|| all.next())
}
fn is_figures(s: &str) -> bool {
    s.starts_with(|c: char| c.is_ascii_digit())
}

pub(crate) fn is_day(s: &str) -> bool {
    let all = parts(s);
    let figures: Vec<&str> = all.iter().map(|p| p.1).filter(|p| is_figures(p)).collect();
    if s.contains('月') {
        return s.contains('日') && figures.len() >= 2 && all.len() <= 6;
    }
    if all.len() == figures.len() {
        // 12/03/2026, 2026-12-03, 03.12.26
        let marks: Vec<char> = s.chars().filter(|c| !c.is_ascii_digit()).collect();
        let long = figures.iter().filter(|f| f.len() == 4).count();
        return figures.len() == 3 && marks.len() == 2 && marks[0] == marks[1] && matches!(marks[0], '/' | '.' | '-') && long <= 1 && figures[1].len() <= 2 && figures.iter().all(|f| matches!(f.len(), 1 | 2 | 4)) && figures[1].parse::<u32>().is_ok_and(|m| m <= 31);
    }
    (1..=2).contains(&figures.len()) && figures.iter().all(|f| f.len() <= 2 || f.len() == 4) && s.split_whitespace().count() <= 5 && all.iter().filter(|p| month(p.1, 0).is_some()).count() == 1
        // Nothing else is said, but the day of the week and the small words around a month.
        && all.iter().all(|p| is_figures(p.1) || month(p.1, 0).is_some() || matches!(&*p.1.to_lowercase(), "de" | "del" | "of" | "the" | "st" | "nd" | "rd" | "th" | "er" | "г") )
}

/// Another day, written as `like` is.
pub(crate) fn write(like: &str, day: i64, language: usize) -> String {
    let (y, m, d) = date(day);
    let all = parts(like);
    let mut out = like.to_string();
    let named = all.iter().find_map(|p| Some((p.0, p.1, month(p.1, language)?)));
    let figures: Vec<(usize, &str)> = all.iter().copied().filter(|p| is_figures(p.1)).collect();
    // What each run of figures is, in order.
    let what: Vec<char> = if named.is_some() {
        figures.iter().map(|f| if f.1.len() == 4 { 'y' } else { 'd' }).collect()
    } else if like.contains('月') || figures.first().is_some_and(|f| f.1.len() == 4) {
        if figures.len() == 2 { vec!['m', 'd'] } else { vec!['y', 'm', 'd'] }
    } else {
        let at = |i: usize| figures.get(i).and_then(|f| f.1.parse::<u32>().ok()).unwrap_or(0);
        if at(0) <= 12 && (at(1) > 12 || language == 0) { vec!['m', 'd', 'y'] } else { vec!['d', 'm', 'y'] }
    };
    let mut to: Vec<(usize, usize, String)> = figures
        .iter()
        .zip(what)
        .map(|((at, f), w)| {
            let n = match w {
                'y' if f.len() == 4 => return (*at, f.len(), y.to_string()),
                'y' => y % 100,
                'm' => m as i64,
                _ => d,
            };
            // 03 stays on two figures, 3 on one.
            let two = f.starts_with('0') || named.is_none() && !like.contains('月') && f.len() == 2 && figures.iter().all(|f| f.1.len() > 1);
            (*at, f.len(), if two { format!("{n:02}") } else { n.to_string() })
        })
        .collect();
    if let Some((at, word, (row, _))) = named {
        let (_, cut, names) = MONTHS[row];
        let is_whole = |m: &str| MONTHS[row - 1].2.split(' ').any(|w| w == m);
        let new = names.split(' ').nth(m - 1).unwrap_or_default();
        let mut c = new.chars();
        let mut new = match (word.chars().count() > 1 && word.chars().all(char::is_uppercase), word.chars().next().is_some_and(char::is_uppercase)) {
            (true, _) => new.to_uppercase(),
            (_, true) => c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default(),
            _ => new.into(),
        };
        let mut long = word.len();
        if cut {
            let point = like[at + long..].starts_with('.');
            long += point as usize;
            if !is_whole(&new.to_lowercase()) && (point || is_whole(&word.to_lowercase())) {
                new.push('.')
            }
        }
        to.push((at, long, new))
    }
    to.sort_by_key(|t| std::cmp::Reverse(t.0));
    for (at, long, new) in to {
        out.replace_range(at..at + long, &new)
    }
    if d != 1 && all.iter().any(|p| p.1 == "er") {
        out = out.replacen("er", "", 1)
    }
    // 3rd, 1st
    for end in ["st", "nd", "rd", "th"] {
        if let Some(n) = Number::find(&out).filter(|n| named.is_some() && all.iter().any(|p| p.1 == end) && out[n.to..].starts_with(end)) {
            let right = match (d % 10, d) {
                (_, 11..=13) => "th",
                (1, _) => "st",
                (2, _) => "nd",
                (3, _) => "rd",
                _ => "th",
            };
            out.replace_range(n.to..n.to + 2, right);
            break;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_day_keeps_the_way_it_is_written() {
        // The 5th of April 2026.
        let day = read("2026-04-05").unwrap();
        for (like, language, to) in [
            ("Mar 3, 2026", 0, "Apr 5, 2026"),
            ("December 25", 0, "April 5"),
            ("DEC 25", 0, "APR 5"),
            ("March 21st, 2025", 0, "April 5th, 2026"),
            ("12/25/2025", 0, "04/05/2026"),
            ("3/7/25", 0, "4/5/26"),
            ("25/12/2025", 0, "05/04/2026"),
            ("03/12/2025", 3, "05/04/2026"),
            ("2025-12-31", 0, "2026-04-05"),
            ("31.12.25", 1, "05.04.26"),
            ("3 mars 2025", 3, "5 avril 2026"),
            ("3 janv. 2025", 3, "5 avr. 2026"),
            ("1er mai", 3, "5 avril"),
            ("3 de marzo de 2025", 2, "5 de abril de 2026"),
            ("3. Dezember 2025", 1, "5. April 2026"),
            ("3 декабря 2025 г.", 7, "5 апреля 2026 г."),
            ("2025年12月3日", 5, "2026年4月5日"),
            ("12月3日", 8, "4月5日"),
        ] {
            assert!(is_day(like), "{like}");
            assert_eq!(write(like, day, language), to, "{like}")
        }
        for no in ["May", "Maybe 3 of us", "Top 10", "Step 2 of 4", "3.14", "1.2.3.4", "10-20", "555-0199", "Mar 3 is when we open"] {
            assert!(!is_day(no), "{no}")
        }
        assert_eq!([read("2026-02-30"), read("2026-12-1"), read("soon"), read("2026-04-05x")], [None; 4]);
        assert_eq!(read("2026-04-05T10:00:00Z"), Some(day));
        assert_eq!(date(0), (1970, 1, 1))
    }
}
