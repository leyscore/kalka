//! Predefined counter styles and @counter-style.
use crate::cascade::Cascade;
use crate::css::*;

pub enum Marker {
    /// disc, circle, square, disclosure-open, disclosure-closed
    Sym(u8),
    /// prefix + text + suffix
    Text(String),
}

const ALPHA: &[(&str, char, usize)] = &[("lower-alpha", 'a', 26), ("lower-latin", 'a', 26), ("upper-alpha", 'A', 26), ("upper-latin", 'A', 26)];
const NUMERIC: &[(&str, u32)] = &[
    ("arabic-indic", 0x660), ("bengali", 0x9e6), ("cambodian", 0x17e0), ("khmer", 0x17e0), ("devanagari", 0x966), ("gujarati", 0xae6), ("gurmukhi", 0xa66), ("kannada", 0xce6),
    ("lao", 0xed0), ("malayalam", 0xd66), ("mongolian", 0x1810), ("myanmar", 0x1040), ("oriya", 0xb66), ("persian", 0x6f0), ("urdu", 0x6f0), ("tamil", 0xbe6), ("telugu", 0xc66), ("thai", 0xe50), ("tibetan", 0xf20),
];
const LISTS: &[(&str, bool, &str)] = &[
    ("lower-greek", true, "αβγδεζηθικλμνξοπρστυφχψω"),
    ("hiragana", true, "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわゐゑをん"),
    ("hiragana-iroha", true, "いろはにほへとちりぬるをわかよたれそつねならむうゐのおくやまけふこえてあさきゆめみしゑひもせす"),
    ("katakana", true, "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヰヱヲン"),
    ("katakana-iroha", true, "イロハニホヘトチリヌルヲワカヨタレソツネナラムウヰノオクヤマケフコエテアサキユメミシヱヒモセス"),
    ("cjk-earthly-branch", false, "子丑寅卯辰巳午未申酉戌亥"),
    ("cjk-heavenly-stem", false, "甲乙丙丁戊己庚辛壬癸"),
    ("ethiopic-halehame", true, "ሀለሐመሠረሰቀበተኀነአከወዐዘየደገጠጰጸፀፈፐ"),
    ("ethiopic-halehame-am", true, "ሀለሐመሠረሰሸቀበተቸኀነኘአከኸወዐዘዠየደጀገጠጨጰጸፀፈፐ"),
    ("ethiopic-halehame-ti-er", true, "ሀለሐመረሰሸቀቐበተቸነኘአከኸወዐዘዠየደጀገጠጨጰጸፈፐ"),
    ("ethiopic-halehame-ti-et", true, "ሀለሐመሠረሰሸቀቐበተቸኀነኘአከኸወዐዘዠየደጀገጠጨጰጸፀፈፐ"),
    ("hangul", true, "가나다라마바사아자차카타파하"),
    ("hangul-consonant", true, "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ"),
];
const ROMAN: &[(i32, &str)] = &[(1000, "m"), (900, "cm"), (500, "d"), (400, "cd"), (100, "c"), (90, "xc"), (50, "l"), (40, "xl"), (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i")];
const ARM_U: &str = "Ա1Բ2Գ3Դ4Ե5Զ6Է7Ը8Թ9Ժ10Ի20Լ30Խ40Ծ50Կ60Հ70Ձ80Ղ90Ճ100Մ200Յ300Ն400Շ500Ո600Չ700Պ800Ջ900Ռ1000Ս2000Վ3000Տ4000Ր5000Ց6000Ւ7000Փ8000Ք9000";
const GEO: &str = "ა1ბ2გ3დ4ე5ვ6ზ7ჱ8თ9ი10კ20ლ30მ40ნ50ჲ60ო70პ80ჟ90რ100ს200ტ300ჳ400ფ500ქ600ღ700ყ800შ900ჩ1000ც2000ძ3000წ4000ჭ5000ხ6000ჴ7000ჯ8000ჰ9000ჵ10000";
const HEB: &str = "א1ב2ג3ד4ה5ו6ז7ח8ט9י10כ20ל30מ40נ50ס60ע70פ80צ90ק100ר200ש300ת400";

fn additive_list(s: &str) -> Vec<(i32, String)> {
    let mut v: Vec<(i32, String)> = vec![];
    let mut c = s.chars().peekable();
    while let Some(x) = c.next() {
        let mut n = 0;
        while let Some(d) = c.peek().and_then(|d| d.to_digit(10)) {
            n = n * 10 + d as i32;
            c.next();
        }
        v.push((n, x.to_string()))
    }
    v.reverse();
    v
}
fn additive(mut n: i32, l: &[(i32, String)]) -> Option<String> {
    if n == 0 {
        return l.iter().find(|x| x.0 == 0).map(|x| x.1.clone());
    }
    let mut o = String::new();
    for (w, s) in l {
        if *w == 0 {
            continue;
        }
        let k = n / w;
        if k > 1000 {
            return None;
        }
        for _ in 0..k {
            o.push_str(s)
        }
        n %= w
    }
    (n == 0).then_some(o)
}
fn alphabetic(mut n: i32, s: &[String]) -> Option<String> {
    if n < 1 || s.len() < 2 {
        return None;
    }
    let l = s.len() as i32;
    let mut o = vec![];
    while n > 0 {
        n -= 1;
        o.push(s[(n % l) as usize].clone());
        n /= l
    }
    o.reverse();
    Some(o.concat())
}
fn positional(n: i32, s: &[String]) -> Option<String> {
    if s.len() < 2 {
        return None;
    }
    let l = s.len() as u32;
    let mut m = n.unsigned_abs();
    let mut o = vec![];
    loop {
        o.push(s[(m % l) as usize].clone());
        m /= l;
        if m == 0 {
            break;
        }
    }
    o.reverse();
    Some(o.concat())
}
fn chars(s: &str) -> Vec<String> {
    s.chars().map(|c| c.to_string()).collect()
}

/// Long numbers of Chinese, Japanese and Korean.
fn cjk(n: i32, name: &str) -> Option<String> {
    let kind = match name {
        "simp-chinese-informal" | "cjk-ideographic" | "trad-chinese-informal" | "simp-chinese-formal" | "trad-chinese-formal" => 0,
        "japanese-informal" | "japanese-formal" => 1,
        "korean-hangul-formal" | "korean-hanja-informal" | "korean-hanja-formal" => 2,
        _ => return None,
    };
    let (dg, un, neg, wan) = match name {
        "simp-chinese-informal" => ("零一二三四五六七八九", "十百千", "负", "万亿"),
        "trad-chinese-informal" | "cjk-ideographic" => ("零一二三四五六七八九", "十百千", "負", "萬億"),
        "simp-chinese-formal" => ("零壹贰叁肆伍陆柒捌玖", "拾佰仟", "负", "万亿"),
        "trad-chinese-formal" => ("零壹貳參肆伍陸柒捌玖", "拾佰仟", "負", "萬億"),
        "japanese-informal" => ("〇一二三四五六七八九", "十百千", "マイナス", "万億"),
        "japanese-formal" => ("零壱弐参四伍六七八九", "拾百阡", "マイナス", "萬億"),
        "korean-hangul-formal" => ("영일이삼사오육칠팔구", "십백천", "마이너스 ", "만억"),
        "korean-hanja-informal" => ("零一二三四五六七八九", "十百千", "마이너스 ", "萬億"),
        _ => ("零壹貳參四五六七八九", "拾百仟", "마이너스 ", "萬億"),
    };
    let (dg, un, wan) = (chars(dg), chars(un), chars(wan));
    if n == 0 {
        return Some(dg[0].clone());
    }
    let m = n.unsigned_abs();
    let informal = name.contains("informal") || name == "cjk-ideographic";
    let grp = |g: u32, first: bool| {
        let ds = [g / 1000, g / 100 % 10, g / 10 % 10, g % 10];
        let mut o = String::new();
        let mut zero = false;
        for (i, &d) in ds.iter().enumerate() {
            if d == 0 {
                zero = !o.is_empty() || (!first && kind == 0);
                continue;
            }
            if zero && kind == 0 {
                o.push_str(&dg[0])
            }
            zero = false;
            let drop1 = d == 1 && i < 3 && ((kind == 0 && informal && i == 2 && g < 20) || (kind == 1 && informal) || (kind == 2 && informal));
            if !drop1 {
                o.push_str(&dg[d as usize])
            }
            if i < 3 {
                o.push_str(&un[2 - i])
            }
        }
        o
    };
    let mut parts = vec![];
    let gs = [m / 100_000_000, m / 10_000 % 10_000, m % 10_000];
    for (i, &g) in gs.iter().enumerate() {
        if g == 0 {
            continue;
        }
        let mut s = grp(g, parts.is_empty());
        if i < 2 {
            if s == dg[1] && kind == 2 && informal {
                s = String::new()
            }
            s.push_str(&wan[1 - i])
        }
        parts.push(s)
    }
    let s = parts.join(if kind == 2 { " " } else { "" });
    Some(if n < 0 { format!("{neg}{s}") } else { s })
}

fn builtin(name: &str, n: i32) -> Option<Option<String>> {
    if name == "decimal" {
        return Some(Some(n.to_string()));
    }
    if name == "decimal-leading-zero" {
        return Some(Some(format!("{n:02}")));
    }
    if let Some(a) = ALPHA.iter().find(|a| a.0 == name) {
        let s: Vec<String> = (0..a.2).map(|i| ((a.1 as u8 + i as u8) as char).to_string()).collect();
        return Some(alphabetic(n, &s));
    }
    if let Some(a) = NUMERIC.iter().find(|a| a.0 == name) {
        let s: Vec<String> = (0..10).map(|i| char::from_u32(a.1 + i).unwrap().to_string()).collect();
        return Some(positional(n, &s).map(|s| if n < 0 { format!("-{s}") } else { s }));
    }
    if name == "cjk-decimal" {
        return Some(if n < 0 { None } else { positional(n, &chars("〇一二三四五六七八九")) });
    }
    if let Some(a) = LISTS.iter().find(|a| a.0 == name) {
        let c = chars(a.2);
        return Some(if a.1 { alphabetic(n, &c) } else if n >= 1 && n as usize <= c.len() { Some(c[n as usize - 1].clone()) } else { None });
    }
    Some(match name {
        "lower-roman" | "upper-roman" => {
            if !(1..=3999).contains(&n) {
                None
            } else {
                let l: Vec<(i32, String)> = ROMAN.iter().map(|x| (x.0, x.1.to_string())).collect();
                additive(n, &l).map(|s| if name == "upper-roman" { s.to_uppercase() } else { s })
            }
        }
        "armenian" | "upper-armenian" | "lower-armenian" => {
            if !(1..=9999).contains(&n) {
                None
            } else {
                additive(n, &additive_list(ARM_U)).map(|s| if name == "lower-armenian" { s.to_lowercase() } else { s })
            }
        }
        "georgian" => if (1..=19999).contains(&n) { additive(n, &additive_list(GEO)) } else { None },
        "hebrew" => {
            if !(1..=10999).contains(&n) {
                None
            } else {
                let l = additive_list(HEB);
                let part = |m: i32| {
                    let r = m % 100;
                    if r == 15 || r == 16 {
                        additive(m - r, &l).unwrap_or_default() + if r == 15 { "טו" } else { "טז" }
                    } else {
                        additive(m, &l).unwrap_or_default()
                    }
                };
                let mut s = String::new();
                if n >= 1000 {
                    s = part(n / 1000);
                    s.push('׳')
                }
                if n % 1000 > 0 {
                    s += &part(n % 1000)
                }
                Some(s)
            }
        }
        "ethiopic-numeric" => {
            if n < 1 {
                None
            } else if n == 1 {
                Some("፩".into())
            } else {
                let mut g = vec![];
                let mut m = n;
                while m > 0 {
                    g.push(m % 100);
                    m /= 100
                }
                let mut o = String::new();
                for i in (0..g.len()).rev() {
                    let v = g[i];
                    let odd = i % 2 == 1;
                    let hide = v == 0 || (v == 1 && i == g.len() - 1 && i > 0) || (v == 1 && odd);
                    if !hide {
                        if v / 10 > 0 {
                            o.push(char::from_u32(0x1371 + v as u32 / 10).unwrap())
                        }
                        if v % 10 > 0 {
                            o.push(char::from_u32(0x1368 + v as u32 % 10).unwrap())
                        }
                    }
                    if i > 0 {
                        if odd {
                            if v != 0 {
                                o.push('፻')
                            }
                        } else {
                            o.push('፼')
                        }
                    }
                }
                Some(o)
            }
        }
        "disc" => Some("•".into()),
        "circle" => Some("◦".into()),
        "square" => Some("■".into()),
        "disclosure-open" => Some("▾".into()),
        "disclosure-closed" => Some("▸".into()),
        "none" => Some(String::new()),
        _ => return cjk(n, name).map(Some).or_else(|| {
            ["simp-chinese-informal", "cjk-ideographic", "trad-chinese-informal", "simp-chinese-formal", "trad-chinese-formal", "japanese-informal", "japanese-formal", "korean-hangul-formal", "korean-hanja-informal", "korean-hanja-formal"]
                .contains(&name)
                .then_some(Some(positional(n, &chars("〇一二三四五六七八九")).unwrap()))
        }),
    })
}
/// (prefix, suffix) of the predefined styles
fn affix(name: &str) -> &'static str {
    match name {
        "disc" | "circle" | "square" | "disclosure-open" | "disclosure-closed" => " ",
        n if n.starts_with("cjk") || n.starts_with("simp-") || n.starts_with("trad-") || n.starts_with("japanese") || n.starts_with("hiragana") || n.starts_with("katakana") => "、",
        n if n.starts_with("korean") => ", ",
        "ethiopic-numeric" => "/ ",
        n if n.starts_with("ethiopic-halehame") => "፦ ",
        _ => ". ",
    }
}

fn sym(t: &T) -> Option<String> {
    match t {
        T::Str(s) => Some(s.to_string()),
        T::Ident(s) if !matches!(&*s.to_ascii_lowercase(), "inherit" | "initial" | "unset" | "revert" | "revert-layer" | "default") => Some(s.to_string()),
        _ => None,
    }
}
fn int(t: &T) -> Option<i32> {
    match t {
        T::Num(_, Some(n)) => Some(*n),
        T::Func(n, _) if &**n == "calc" => {
            // A computed value out of bounds is brought back within the bounds
            let st = crate::style::Style::default();
            let m = |_: &crate::style::Style| [8.0, 8.0, 12.0, 16.0, 18.0];
            let cx = crate::props::Cx { parent: &st, init: &st, root_fs: 16.0, root_lh: 18.0, vw: 0.0, vh: 0.0, cq: (0.0, 0.0), quirks: false, metrics: &m, svg: false, night: false, script: 1.0 };
            cx.num(&st, t).map(|v| (v.round() as i32).max(0))
        }
        _ => None,
    }
}
struct Def {
    system: String,
    sys_arg: Option<T>,
    symbols: Vec<String>,
    add: Vec<(i32, String)>,
    neg: Option<(String, String)>,
    prefix: Option<String>,
    suffix: Option<String>,
    range: Option<Option<Vec<(i32, i32)>>>,
    pad: Option<(i32, String)>,
    fallback: Option<String>,
}
fn additive_symbols(v: &[T]) -> Option<Vec<(i32, String)>> {
    let mut o: Vec<(i32, String)> = vec![];
    for p in split_comma(v) {
        let (a, b) = match &no_ws(p)[..] {
            [a, b] => (a.clone(), b.clone()),
            _ => return None,
        };
        let (n, s) = match (int(&a), int(&b)) {
            (Some(n), _) => (n, sym(&b)?),
            (_, Some(n)) => (n, sym(&a)?),
            _ => return None,
        };
        if n < 0 || o.last().is_some_and(|l| l.0 <= n) {
            return None;
        }
        o.push((n, s))
    }
    Some(o)
}
fn ranges(v: &[T]) -> Option<Option<Vec<(i32, i32)>>> {
    if let [t] = &no_ws(v)[..] {
        if t.is("auto") {
            return Some(None);
        }
    }
    let mut o = vec![];
    for p in split_comma(v) {
        let v = |t: &T, inf: i32| if t.is("infinite") { Some(inf) } else { int(t) };
        match &no_ws(p)[..] {
            [a, b] => {
                let r = (v(a, i32::MIN)?, v(b, i32::MAX)?);
                if r.0 > r.1 {
                    return None;
                }
                o.push(r)
            }
            _ => return None,
        }
    }
    Some(Some(o))
}
fn def(c: &Cascade, name: &str) -> Option<Def> {
    // These names cannot be redefined
    if matches!(&*name.to_ascii_lowercase(), "decimal" | "disc" | "square" | "circle" | "disclosure-open" | "disclosure-closed" | "none") {
        return None;
    }
    // A predefined name is read without regard to case
    let low = name.to_ascii_lowercase();
    let known = low != name && builtin(&low, 1).is_some();
    let d = c.counter_style(if known { &low } else { name })?;
    // The last valid declaration wins
    fn last<R>(d: &[Decl], k: &str, f: impl Fn(&[T]) -> Option<R>) -> Option<R> {
        d.iter().rev().filter(|x| &*x.name == k).find_map(|x| f(&no_ws(&x.value)))
    }
    let one = |v: &[T]| if let [t] = v { sym(t) } else { None };
    let s = last(d, "system", |v| {
        let k = v.first()?.ident()?.to_ascii_lowercase();
        let ok = match (&*k, v.len()) {
            ("cyclic" | "numeric" | "alphabetic" | "symbolic" | "additive" | "fixed", 1) => true,
            ("fixed", 2) => int(&v[1]).is_some(),
            ("extends", 2) => v[1].ident().is_some(),
            _ => false,
        };
        ok.then(|| (k, v.get(1).cloned()))
    })
    .unwrap_or(("symbolic".into(), None));
    let o = Def {
        system: s.0,
        sys_arg: s.1,
        symbols: last(d, "symbols", |v| v.iter().map(sym).collect::<Option<Vec<_>>>()).unwrap_or_default(),
        add: last(d, "additive-symbols", additive_symbols).unwrap_or_default(),
        neg: last(d, "negative", |v| match v {
            [a] => Some((sym(a)?, String::new())),
            [a, b] => Some((sym(a)?, sym(b)?)),
            _ => None,
        }),
        prefix: last(d, "prefix", one),
        suffix: last(d, "suffix", one),
        range: last(d, "range", ranges),
        pad: last(d, "pad", |v| match v {
            [a, b] => match (int(a), int(b)) {
                (Some(n), _) if n >= 0 => Some((n, sym(b)?)),
                (_, Some(n)) if n >= 0 => Some((n, sym(a)?)),
                _ => None,
            },
            _ => None,
        }),
        fallback: last(d, "fallback", |v| if let [t] = v { t.ident().map(|s| s.to_string()) } else { None }),
    };
    let ok = match o.system.as_str() {
        "alphabetic" | "numeric" => o.symbols.len() >= 2,
        "additive" => !o.add.is_empty(),
        "extends" => o.symbols.is_empty() && o.add.is_empty(),
        _ => !o.symbols.is_empty(),
    };
    ok.then_some(o)
}
/// Style whose algorithm `name` takes over; a circle of inheritance falls back to decimal.
fn base_of(c: &Cascade, name: &str, d: &Def) -> Option<String> {
    if d.system != "extends" {
        return None;
    }
    let b = d.sys_arg.as_ref().and_then(|t| t.ident()).unwrap_or("decimal").to_string();
    let mut x = b.clone();
    for _ in 0..50 {
        if x == name {
            return Some("decimal".into());
        }
        match def(c, &x) {
            Some(e) if e.system == "extends" => x = e.sys_arg.as_ref().and_then(|t| t.ident()).unwrap_or("decimal").to_string(),
            _ => break,
        }
    }
    let known = def(c, &b).is_some() || builtin(&b.to_ascii_lowercase(), 1).is_some();
    Some(if known { b } else { "decimal".into() })
}

fn rep(c: &Cascade, name: &str, n: i32, depth: u32) -> String {
    if depth > 8 {
        return n.to_string();
    }
    // Follows the "extends": each setting comes from the first style that gives it
    let (mut neg, mut rng, mut pd, mut fall) = (None, None, None, None);
    let mut cur = name.to_string();
    let mut top = None;
    for _ in 0..50 {
        let Some(d) = def(c, &cur) else { break };
        neg = neg.or(d.neg.clone());
        rng = rng.or(d.range.clone());
        pd = pd.or(d.pad.clone());
        fall = fall.or(d.fallback.clone());
        match base_of(c, &cur, &d) {
            Some(b) => cur = b,
            None => {
                top = Some(d);
                break;
            }
        }
    }
    let neg = neg.unwrap_or(("-".into(), String::new()));
    let rng = rng.flatten();
    let given = rng.as_ref().map(|r| r.iter().any(|r| r.0 <= n && n <= r.1));
    let v = n.saturating_neg();
    let extra = neg.0.chars().count() + neg.1.chars().count();
    let out = if let Some(d) = top {
        let first = d.sys_arg.as_ref().and_then(int).unwrap_or(1);
        let ok = given.unwrap_or(match d.system.as_str() {
            "alphabetic" | "symbolic" => n >= 1,
            "additive" => n >= 0,
            _ => true,
        });
        let uses = n < 0 && matches!(d.system.as_str(), "symbolic" | "alphabetic" | "numeric" | "additive");
        let v = if uses { v } else { n };
        let l = d.symbols.len() as i32;
        let r = if !ok {
            None
        } else {
            match d.system.as_str() {
                "cyclic" => Some(d.symbols[(n - 1).rem_euclid(l) as usize].clone()),
                "fixed" => (n >= first && n - first < l).then(|| d.symbols[(n - first) as usize].clone()),
                "symbolic" => (v >= 1 && v < 100000).then(|| d.symbols[((v - 1) % l) as usize].repeat(((v + l - 1) / l) as usize)),
                "alphabetic" => alphabetic(v, &d.symbols),
                "numeric" => positional(v, &d.symbols),
                "additive" => additive(v, &d.add),
                _ => None,
            }
        };
        r.map(|s| (s, uses))
    } else if given == Some(false) {
        None
    } else {
        let b = cur.to_ascii_lowercase();
        let simple = !b.contains("chinese") && !b.contains("japanese") && !b.contains("korean") && b != "cjk-ideographic";
        if n < 0 && simple && !(name == cur && b == "decimal-leading-zero") {
            // The sign is placed apart; outside its original range, the algorithm is still used if a range is given
            let own = matches!(b.as_str(), "decimal" | "decimal-leading-zero" | "disc" | "circle" | "square" | "disclosure-open" | "disclosure-closed") || NUMERIC.iter().any(|a| a.0 == b);
            if own || given == Some(true) {
                if b == "decimal-leading-zero" && pd.is_none() {
                    pd = Some((2, "0".into()))
                }
                let b = if b == "decimal-leading-zero" { "decimal" } else { &b };
                builtin(b, v).flatten().map(|s| (s, !matches!(b, "disc" | "circle" | "square" | "disclosure-open" | "disclosure-closed")))
            } else {
                None
            }
        } else {
            match builtin(&b, n) {
                // A given range replaces the original one
                Some(None) if given == Some(true) && b.ends_with("-roman") && n > 3999 => {
                    let l: Vec<(i32, String)> = ROMAN.iter().map(|x| (x.0, x.1.to_string())).collect();
                    additive(n, &l).map(|s| (if b == "upper-roman" { s.to_uppercase() } else { s }, false))
                }
                Some(r) => r.map(|s| (s, false)),
                None => Some((n.to_string(), false)),
            }
        }
    };
    match out {
        Some((s, uses)) => {
            let s = pad(s, &pd, if uses { extra } else { 0 });
            if uses { format!("{}{}{}", neg.0, s, neg.1) } else { s }
        }
        None => rep(c, fall.as_deref().filter(|f| *f != name).unwrap_or(if cur.starts_with("cjk-") || cur.contains("chinese") || cur.contains("japanese") || cur.contains("korean") { "cjk-decimal" } else { "decimal" }), n, depth + 1),
    }
}
fn pad(s: String, p: &Option<(i32, String)>, extra: usize) -> String {
    match p {
        Some((n, x)) => {
            let k = (*n as usize).saturating_sub(s.chars().filter(|c| !unicode_normalization::char::is_combining_mark(*c)).count() + extra);
            x.repeat(k.min(10000)) + &s
        }
        None => s,
    }
}
fn affixes(c: &Cascade, name: &str, depth: u32) -> (String, String) {
    if name.starts_with("\0y") {
        return (String::new(), " ".into());
    }
    if let Some(d) = def(c, name) {
        let (mut p, mut s) = (String::new(), ". ".to_string());
        if let Some(b) = base_of(c, name, &d).filter(|_| depth < 50) {
            (p, s) = affixes(c, &b, depth + 1)
        }
        return (d.prefix.unwrap_or(p), d.suffix.unwrap_or(s));
    }
    let l = name.to_ascii_lowercase();
    (String::new(), if builtin(&l, 1).is_some() { affix(&l) } else { ". " }.to_string())
}

/// Anonymous style symbols(): (type, symbols).
pub fn symbols(kind: &str, sy: &[std::rc::Rc<str>], n: i32) -> String {
    let s: Vec<String> = sy.iter().map(|x| x.to_string()).collect();
    let l = s.len() as i32;
    match kind {
        "cyclic" => Some(s[(n - 1).rem_euclid(l) as usize].clone()),
        "fixed" => (n >= 1 && n <= l).then(|| s[(n - 1) as usize].clone()),
        "alphabetic" => alphabetic(n, &s),
        "numeric" => positional(n, &s).map(|x| if n < 0 { format!("-{x}") } else { x }),
        _ => (n >= 1).then(|| s[((n - 1) % l) as usize].repeat(((n + l - 1) / l) as usize)),
    }
    .unwrap_or(n.to_string())
}

/// Text of counter() in a given style (including the forms encoded by `props`).
pub fn text(c: &Cascade, style: &str, n: i32) -> String {
    if let Some(s) = style.strip_prefix("\0s") {
        return s.to_string();
    }
    if let Some(s) = style.strip_prefix("\0y") {
        let mut p = s.split('\0');
        let k = p.next().unwrap_or("symbolic");
        let v: Vec<std::rc::Rc<str>> = p.map(|x| x.into()).collect();
        return if v.is_empty() { n.to_string() } else { symbols(k, &v, n) };
    }
    if style.eq_ignore_ascii_case("none") {
        return String::new();
    }
    rep(c, style, n, 0)
}
/// Drawn triangle (3 open, 4 closed): the style itself or a style that inherits from it.
pub fn triangle(c: &Cascade, name: &str) -> Option<u8> {
    let mut x = name.to_string();
    for _ in 0..50 {
        match &*x.to_ascii_lowercase() {
            "disclosure-open" => return Some(3),
            "disclosure-closed" => return Some(4),
            _ => {}
        }
        let d = def(c, &x)?;
        x = base_of(c, &x, &d)?
    }
    None
}
pub fn marker(c: &Cascade, name: &str, n: i32) -> Marker {
    if let Some(k) = triangle(c, name) {
        return Marker::Sym(k);
    }
    {
        let k = match &*name.to_ascii_lowercase() {
            "disc" => 0,
            "circle" => 1,
            "square" => 2,
            _ => 9,
        };
        if k < 9 {
            return Marker::Sym(k);
        }
    }
    let (p, s) = affixes(c, name, 0);
    Marker::Text(format!("{p}{}{s}", text(c, name, n)))
}
