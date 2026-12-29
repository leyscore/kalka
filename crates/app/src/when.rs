// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Days and hours, as the language of the interface writes them and on the person's clock.
use crate::state::now;
use crate::words::{self, say, t};

/// By language, in the order of `words::LANGUAGES`: the short names of the months, then a day of this
/// year and one of another, with `D`, `M` and `Y`.
const WRITTEN: [(&str, &str, &str); 9] = [
    ("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec", "M D", "M D, Y"),
    ("Jan. Feb. März Apr. Mai Juni Juli Aug. Sept. Okt. Nov. Dez.", "D. M", "D. M Y"),
    ("ene feb mar abr may jun jul ago sept oct nov dic", "D M", "D M Y"),
    ("janv. févr. mars avr. mai juin juil. août sept. oct. nov. déc.", "D M", "D M Y"),
    ("gen feb mar apr mag giu lug ago set ott nov dic", "D M", "D M Y"),
    ("1 2 3 4 5 6 7 8 9 10 11 12", "M月D日", "Y年M月D日"),
    ("sty lut mar kwi maj cze lip sie wrz paź lis gru", "D M", "D M Y"),
    ("янв. февр. мар. апр. мая июн. июл. авг. сент. окт. нояб. дек.", "D M", "D M Y г."),
    ("1 2 3 4 5 6 7 8 9 10 11 12", "M月D日", "Y年M月D日"),
];

/// The day since 1970 and the second in it, on the person's clock.
pub(crate) fn local(at: i64) -> (i64, i64) {
    let at = at + kalka_sys::clock_offset_at(at);
    (at.div_euclid(86_400), at.rem_euclid(86_400))
}

/// The day it is on the person's clock, in days since 1970.
pub fn today() -> i64 {
    local(now()).0
}

/// The moment this second of a day comes, on the person's clock.
pub(crate) fn on_day(day: i64, second: i64) -> i64 {
    let at = day * 86_400 + second;
    at - kalka_sys::clock_offset_at(at - kalka_sys::clock_offset_at(at))
}
/// Monday is 0.
pub(crate) fn weekday(day: i64) -> i64 {
    (day + 3).rem_euclid(7)
}

/// `14:05`, or `2:05 PM` in English. Moments are seconds since 1970.
pub fn hour(at: i64) -> String {
    written_hour(local(at).1)
}
/// `Dec 25`, with its year when it is not this one.
pub fn day(at: i64) -> String {
    written_day(local(at).0, local(now()).0)
}
/// The hour alone for today.
pub fn moment(at: i64) -> String {
    let ((d, s), (today, _)) = (local(at), local(now()));
    if d == today { written_hour(s) } else { format!("{}, {}", written_day(d, today), written_hour(s)) }
}
/// How long since, then the day once a week went by.
pub fn ago(at: i64) -> String {
    let s = (now() - at).max(0);
    let (n, words) = match s {
        0..60 => return t("Just now").into(),
        60..3600 => (s / 60, "{0} min ago"),
        3600..86_400 => (s / 3600, "{0} h ago"),
        86_400..604_800 => (s / 86_400, "{0} d ago"),
        _ => return day(at),
    };
    say(words, &[&n])
}

pub(crate) fn written_hour(second: i64) -> String {
    let (h, m) = (second / 3600, second / 60 % 60);
    if words::now() > 0 {
        return format!("{h:02}:{m:02}");
    }
    format!("{}:{m:02} {}", (h + 11) % 12 + 1, if h < 12 { "AM" } else { "PM" })
}
fn written_day(day: i64, today: i64) -> String {
    let (months, short, long) = WRITTEN[words::now()];
    let (y, m, d) = date(day);
    let mut out = String::new();
    for c in if y == date(today).0 { short } else { long }.chars() {
        match c {
            'D' => out += &d.to_string(),
            'M' => out += months.split(' ').nth(m as usize - 1).unwrap_or_default(),
            'Y' => out += &y.to_string(),
            c => out.push(c),
        }
    }
    out
}
/// Year, month and day of a number of days since 1970, by eras of 400 years that begin on a 1st of March.
pub fn date(day: i64) -> (i64, i64, i64) {
    let z = day + 719_468;
    let era = z.div_euclid(146_097);
    let n = z.rem_euclid(146_097);
    let y = (n - n / 1460 + n / 36_524 - n / 146_096) / 365;
    let left = n - (365 * y + y / 4 - y / 100);
    let m = (5 * left + 2) / 153;
    let d = left - (153 * m + 2) / 5 + 1;
    let month = if m < 10 { m + 3 } else { m - 9 };
    (y + era * 400 + (month <= 2) as i64, month, d)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::words::{LANGUAGES, speak};

    /// The 25th of December 2026, and the 1st of March before it.
    const CHRISTMAS: i64 = 20_812;

    #[test]
    fn a_day_is_written_as_the_language_does() {
        assert_eq!(date(CHRISTMAS), (2026, 12, 25));
        assert_eq!((date(0), date(11_016), date(-1)), ((1970, 1, 1), (2000, 2, 29), (1969, 12, 31)));
        let all = LANGUAGES.map(|l| {
            speak(l.0);
            [written_day(CHRISTMAS, CHRISTMAS + 1), written_day(CHRISTMAS, CHRISTMAS + 30), written_hour(14 * 3600 + 300)].join("; ")
        });
        speak("en");
        assert_eq!(
            all,
            [
                "Dec 25; Dec 25, 2026; 2:05 PM",
                "25. Dez.; 25. Dez. 2026; 14:05",
                "25 dic; 25 dic 2026; 14:05",
                "25 déc.; 25 déc. 2026; 14:05",
                "25 dic; 25 dic 2026; 14:05",
                "12月25日; 2026年12月25日; 14:05",
                "25 gru; 25 gru 2026; 14:05",
                "25 дек.; 25 дек. 2026 г.; 14:05",
                "12月25日; 2026年12月25日; 14:05",
            ]
        );
        assert_eq!([0, 12 * 3600, 86_340].map(written_hour), ["12:00 AM", "12:00 PM", "11:59 PM"]);
        for w in WRITTEN {
            assert_eq!(w.0.split(' ').count(), 12)
        }
    }

    #[test]
    fn what_is_old_says_its_day() {
        assert_eq!([0, 90, 7300, 180_000].map(|s| ago(now() - s)), ["Just now", "1 min ago", "2 h ago", "2 d ago"]);
        assert_eq!(ago(now() - 90 * 86_400), day(now() - 90 * 86_400));
        assert_eq!(moment(now()), hour(now()))
    }
}
