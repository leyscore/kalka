//! Quotes of each language (Unicode CLDR data).

/// Languages, then opening and closing marks of the first and second levels.
const QUOTES: &[(&str, [&str; 4])] = &[
    ("ast blo bm br ca cv dyo el es-us eu ewo ie it kab kk lij mg mua nnh pms pt-ao pt-ch pt-cv pt-gq pt-gw pt-lu pt-mo pt-mz pt-pt pt-st pt-tl sc sg ti", ["«", "»", "“", "”"]),
    ("bs-cyrl cs de dsb et hr hsb is ksh lb luy mk nds sk sl", ["„", "“", "‚", "‘"]),
    ("am az-cyrl fa fr-ch gsw jgo kkj mzn rm wae", ["«", "»", "‹", "›"]),
    ("ady dua el-polyton kbd ksf nb nn no rw", ["«", "»", "‘", "’"]),
    ("bas be bua ky os ru sah tyv uk", ["«", "»", "„", "“"]),
    ("fi he lag rn se sn sv yi", ["”", "”", "’", "’"]),
    ("fr hy oc yav", ["«", "»", "«", "»"]),
    ("ar lld syr ur", ["”", "“", "’", "‘"]),
    ("nmg pl ro", ["„", "”", "«", "»"]),
    ("bg lt prg", ["„", "“", "„", "“"]),
    ("ff-adlm uz-arab uz-cyrl", ["“", "”", "‘", "’"]),
    ("fur ia ti-er", ["‘", "’", "“", "”"]),
    ("ja yue zh-hant", ["「", "」", "『", "』"]),
    ("agq ff", ["„", "”", "‚", "’"]),
    ("tk tn", ["“", "”", "“", "”"]),
    ("kk-arab ug", ["»", "«", "›", "‹"]),
    ("shi zgh", ["«", "»", "„", "”"]),
    ("hu szl", ["„", "”", "»", "«"]),
    ("bs", ["„", "”", "‘", "’"]),
    ("eo", ["“", "”", "«", "»"]),
    ("sr", ["„", "”", "’", "’"]),
    ("uz", ["“", "”", "’", "‘"]),
    ("ka", ["„", "“", "«", "»"]),
    ("nl", ["‘", "’", "‘", "’"]),
    ("fr-ca", ["«", "»", "”", "“"]),
    ("st", ["“", "’", "“", "”"]),
];

pub fn of(lang: &str) -> [&'static str; 4] {
    let l = lang.to_ascii_lowercase();
    let mut l = &l[..];
    loop {
        if let Some(q) = QUOTES.iter().find(|q| q.0.split(' ').any(|x| x == l)) {
            return q.1;
        }
        match l.rfind('-') {
            Some(i) => l = &l[..i],
            None => return ["“", "”", "‘", "’"],
        }
    }
}
