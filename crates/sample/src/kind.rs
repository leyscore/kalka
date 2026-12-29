// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a text holds, from its characters, else from the name of its layer.
use crate::number::Number;
use crate::{day, examples};

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Kind {
    Email,
    Url,
    Username,
    Phone,
    Code,
    Price,
    Percent,
    Stars,
    Rating,
    Time,
    Ago,
    Date,
    Count,
    Person,
    Company,
    Job,
    City,
    Status,
    Title,
    About,
    Review,
}
use Kind::*;

impl Kind {
    pub(crate) fn is_number(self) -> bool {
        matches!(self, Price | Count | Rating | Percent)
    }
    /// Only something of a list, a card or a row holds it: elsewhere such words are most often a heading.
    pub(crate) fn is_of_items(self) -> bool {
        matches!(self, Status | Title | About | Review)
    }
}

pub(crate) const SIGNS: [char; 12] = ['$', '€', '£', '¥', '₽', '₹', '₩', '₺', '₴', '₫', '₪', '₱'];
const CODES: [&str; 18] = ["usd", "eur", "gbp", "chf", "jpy", "cny", "cad", "aud", "rub", "pln", "sek", "nok", "dkk", "czk", "inr", "brl", "zł", "руб"];

/// Words that wait for something else, and what for.
const WAITING: [(Kind, &str); 11] = [
    (Person, "name|full name|your name|user name|author|john doe|jane doe|nom|nom complet|auteur|vollständiger name|autor|nombre|nombre completo|nome|nome completo|autore|имя|автор|imię i nazwisko|名前|氏名|姓名|作者"),
    (Email, "email|e-mail|email address|adresse e-mail|e-mail-adresse|correo|indirizzo email|メール|邮箱|почта"),
    (Title, "title|heading|headline|product name|item|item name|titre|nom du produit|titel|überschrift|produktname|título|nombre del producto|titolo|nome del prodotto|タイトル|商品名|tytuł|nazwa produktu|заголовок|название|标题|商品名称"),
    (About, "description|text|body|body text|paragraph|subtitle|texte|paragraphe|sous-titre|beschreibung|absatz|untertitel|descripción|texto|párrafo|subtítulo|descrizione|testo|paragrafo|sottotitolo|説明|本文|opis|tekst|описание|текст|描述|正文"),
    (Company, "company|company name|entreprise|société|firma|unternehmen|empresa|azienda|会社|会社名|компания|公司"),
    (City, "city|location|ville|lieu|stadt|ort|ciudad|città|都市|miasto|город|城市"),
    (Job, "role|job title|poste|fonction|rolle|beruf|puesto|cargo|ruolo|役職|stanowisko|должность|职位"),
    (Status, "status|statut|estado|stato|状態|статус|状态"),
    (Date, "date|dd/mm/yyyy|mm/dd/yyyy|jj/mm/aaaa|tt.mm.jjjj|datum|fecha|data|日付|дата|日期"),
    (Phone, "phone|phone number|téléphone|telefon|telefonnummer|teléfono|telefono|電話|電話番号|телефон|电话"),
    (Price, "price|prix|preis|precio|prezzo|価格|cena|цена|价格"),
];
/// What the name of a layer says it holds: whole words of it, or the beginning of a long one. The first that
/// fits wins.
const NAMED: [(Kind, &str); 11] = [
    (Title, "title titre titel título titolo tytuł заголовок название タイトル 標題 标题 heading headline product produit produkt producto prodotto товар 商品"),
    (Review, "review avis testimonial témoignage bewertung reseña recensione opinia отзыв レビュー 口コミ 评价 quote citation comment commentaire kommentar comentario commento"),
    (About, "description descripción descrizione beschreibung opis описание 説明 描述 excerpt extrait summary résumé bio body paragraph paragraphe"),
    (Email, "email mail courriel correo メール почта 邮箱"),
    (Phone, "phone telephone téléphone telefon teléfono telefono mobile 電話 телефон 电话"),
    (Company, "company entreprise société firma unternehmen empresa azienda organization organisation 会社 компания 公司"),
    (Job, "role job position poste fonction rolle beruf puesto cargo ruolo stanowisko должность 役職 职位"),
    (City, "city ville location lieu stadt ort ciudad città miasto город address adresse 都市 住所 城市 地址"),
    (Status, "status statut estado stato badge tag pill chip статус 状態 状态"),
    (Date, "date datum fecha дата 日付 日期"),
    (Person, "author auteur autor autore user username customer client member membre kunde cliente fullname автор 作者 氏名 姓名"),
];
/// Alone or with one another, they name a person: `Name`, `Full name`, and not `File name`.
const NAME: &str = " name nom nombre nome nazwisko imię имя 名前 full first last complet complete text label ";
/// First names beside those of the examples.
const FIRST: &str = " john jane james mary michael sarah david emily chris alex anna paul marie pierre jean sophie thomas julie nicolas laura mark lisa robert olivia william isabella max tom kate ben lucy adam eva emma liam sofia lucas alice daniel nina omar carlos maria josé jose ana luca hans peter sam amy ryan kevin steve linda ada grace ";

/// How many words; two letters are one where words are not apart.
pub(crate) fn words(s: &str) -> usize {
    let far = s.chars().filter(|c| matches!(c, 'ぁ'..='ヿ' | '一'..='鿿')).count();
    s.split_whitespace().count().max(far / 2)
}
fn is_number(s: &str, most: usize) -> bool {
    let (a, b) = s.split_once(['.', ',']).unwrap_or((s, "0"));
    (1..=most).contains(&a.len()) && !b.is_empty() && a.bytes().chain(b.bytes()).all(|b| b.is_ascii_digit())
}

fn is_email(s: &str) -> bool {
    let Some((a, b)) = s.split_once('@') else { return false };
    !a.is_empty() && !s.contains(char::is_whitespace) && b.split('.').count() > 1 && b.split('.').all(|p| !p.is_empty() && !p.contains('@'))
}
fn is_url(s: &str) -> bool {
    if s.contains(char::is_whitespace) {
        return false;
    }
    let bare = ["https://", "http://", "www."].iter().find_map(|h| s.strip_prefix(h));
    if let Some(b) = bare {
        return b.len() > 2;
    }
    let host = s.split('/').next().unwrap_or_default();
    host.rsplit_once('.').is_some_and(|(name, end)| matches!(end, "com" | "io" | "fr" | "dev" | "app" | "co" | "net" | "org" | "de" | "es" | "it" | "jp" | "pl" | "ru" | "cn" | "eu") && !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '.')) && name.contains(|c: char| c.is_ascii_alphabetic()))
}
/// Hours and minutes, and what follows them.
pub(crate) fn clock(s: &str) -> Option<(&str, char, &str, &str)> {
    let at = s.find([':', 'h'])?;
    let (h, m) = (&s[..at], s.get(at + 1..at + 3)?);
    let end = s[at + 3..].trim();
    let figures = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    (h.len() <= 2 && figures(h) && figures(m) && matches!(&*end.replace('.', ""), "" | "am" | "pm")).then_some((h, s.as_bytes()[at] as char, m, end))
}
fn is_price(low: &str) -> bool {
    let Some(n) = Number::find(low) else { return false };
    let mut rest = n.put(low, " ");
    let had = rest.len();
    rest.retain(|c| !SIGNS.contains(&c));
    // The dollars of a country: CA$, R$.
    let mut coins = rest.len() < had;
    if coins {
        rest = format!(" {rest} ");
        for c in ["ca", "us", "a", "r", "nz", "hk", "mx"] {
            rest = rest.replacen(&format!(" {c} "), " ", 1)
        }
    }
    let per = rest.find('/').filter(|i| rest[i + 1..].trim().chars().all(char::is_alphabetic));
    let rest = per.map_or(&*rest, |i| &rest[..i]);
    let mut left = rest.split(|c: char| c.is_whitespace() || matches!(c, '-' | '–' | '−' | '+' | '.')).filter(|w| !w.is_empty()).peekable();
    if left.peek().is_none() {
        return coins;
    }
    left.all(|w| {
        let is = CODES.contains(&w) || w == "円" || w == "元";
        coins |= is;
        is
    }) && coins
}
fn is_phone(s: &str) -> bool {
    let groups: Vec<&str> = s.split(|c: char| !c.is_ascii_digit()).filter(|g| !g.is_empty()).collect();
    let figures: usize = groups.iter().map(|g| g.len()).sum();
    let thousands = groups.len() > 1 && groups[1..].iter().all(|g| g.len() == 3) && groups[0].len() < 4 && !s.contains('-');
    (7..=15).contains(&figures) && s.chars().all(|c| c.is_ascii_digit() || matches!(c, '+' | '(' | ')' | '-' | '.' | ' ' | '\u{a0}')) && (s.starts_with(['+', '0', '(']) || groups.len() > 1 && !thousands)
}
fn is_ago(low: &str) -> bool {
    let has = |all: &str| all.split('|').any(|m| low.contains(m));
    let figures = low.contains(|c: char| c.is_ascii_digit());
    let day = "yesterday|today|just now|tomorrow|gestern|heute|gerade eben|ayer|hoy|ahora mismo|hier|aujourd’hui|aujourd'hui|à l’instant|à l'instant|ieri|oggi|adesso|昨日|今日|たった今|wczoraj|dzisiaj|dziś|przed chwilą|вчера|сегодня|только что|昨天|今天|刚刚|last week|la semaine dernière";
    day.split('|').any(|d| low == d || low.strip_prefix(d).is_some_and(|r| r.contains(|c: char| c.is_ascii_digit()) && words(r) <= 2))
        || words(low) <= 5 && figures && (has(" ago|il y a |vor |hace | fa|前| temu| назад") && Number::find(low).is_some_and(|n| n.from == 0 || !low[..n.from].contains(['.', ',']))) && !low.contains(['$', '€', '%'])
}
/// `3h`, `5 min`
pub(crate) fn is_short(low: &str) -> bool {
    let n = low.bytes().take_while(u8::is_ascii_digit).count();
    n > 0 && n < 3 && matches!(low[n..].trim(), "s" | "sec" | "min" | "h" | "d" | "j" | "w" | "sem" | "mo" | "std" | "tage")
}
fn is_count(s: &str) -> bool {
    let s = s.strip_prefix('(').and_then(|s| s.strip_suffix(')')).unwrap_or(s);
    let Some(n) = Number::find(s) else { return false };
    if n.from > 0 && !matches!(&s[..n.from], "+" | "-" | "−") {
        return false;
    }
    let (said, rest) = (&s[n.from..n.to], s[n.to..].trim_start_matches(['k', 'K', 'm', 'M', '万', '+']));
    // A year, and a number that gives an order, count nothing.
    if rest.is_empty() && (said.len() == 4 && (said.starts_with("19") || said.starts_with("20")) || said.len() > 1 && said.starts_with('0') && !said.contains(['.', ','])) {
        return false;
    }
    rest.split_whitespace().count() <= 2 && words(rest) <= 3 && rest.chars().all(|c| c.is_alphabetic() || is_quiet(c)) && (rest.is_empty() || rest.starts_with(char::is_whitespace) || rest.starts_with(|c| c > '\u{2fff}'))
}
fn is_quiet(c: char) -> bool {
    c.is_whitespace() || matches!(c, '-' | '\'' | '’')
}
fn is_person(s: &str) -> bool {
    if ["person", "short person", "long person"].iter().any(|of| examples::all(of).iter().flatten().any(|p| p.split('=').next() == Some(s))) {
        return true;
    }
    let all: Vec<&str> = s.split_whitespace().collect();
    let first = all.first().map(|w| w.to_lowercase()).unwrap_or_default();
    let known = || FIRST.contains(&format!(" {first} ")) || examples::all("person").iter().any(|l| [0, 1, 2, 3, 4, 6].iter().any(|i| l[*i].split(' ').next().is_some_and(|f| f.to_lowercase() == first)));
    (2..=3).contains(&all.len()) && s.chars().count() <= 32 && all.iter().all(|w| w.starts_with(char::is_uppercase)) && known()
}

/// A word that waits for something else, such as `Name` or `Description`.
pub(crate) fn waits(s: &str) -> Option<Kind> {
    let low = s.trim().to_lowercase();
    WAITING.iter().find(|w| w.1.split('|').any(|o| o == low)).map(|w| w.0)
}

fn of_text(s: &str) -> Option<Kind> {
    let low = s.to_lowercase();
    if is_email(&low) {
        return Some(Email);
    }
    if is_url(&low) {
        return Some(Url);
    }
    if s.strip_prefix('@').is_some_and(|r| !r.is_empty() && r.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '.'))) {
        return Some(Username);
    }
    if clock(&low).is_some() {
        return Some(Time);
    }
    let bare = low.trim_start_matches(['+', '-', '−']).trim_start();
    if bare.strip_suffix('%').is_some_and(|n| is_number(n.trim(), 5)) {
        return Some(Percent);
    }
    if s.chars().count() <= 5 && s.chars().all(|c| matches!(c, '★' | '☆' | '⭐')) {
        return Some(Stars);
    }
    let end = low.trim_start_matches(|c: char| c.is_ascii_digit() || matches!(c, '.' | ',')).trim();
    if is_number(low[..low.len() - low.trim_start_matches(|c: char| c.is_ascii_digit() || matches!(c, '.' | ',')).len()].trim(), 2) && matches!(&*end.replace(' ', ""), "/5" | "/10" | "★" | "⭐" | "star" | "stars" | "étoile" | "étoiles" | "sterne" | "estrellas" | "stelle") {
        return Some(Rating);
    }
    if is_price(&low) {
        return Some(Price);
    }
    if day::is_day(s) {
        return Some(Date);
    }
    if is_ago(&low) || is_short(s) {
        return Some(Ago);
    }
    if s.strip_prefix('#').is_some_and(|r| r.trim().len() >= 3 && r.contains(|c: char| c.is_ascii_digit()) && r.trim().chars().all(|c| c.is_ascii_digit() || c.is_ascii_uppercase() || c == '-')) {
        return Some(Code);
    }
    if is_phone(s) {
        return Some(Phone);
    }
    if is_count(s) {
        return Some(Count);
    }
    if let Some(k) = waits(&low) {
        return Some(k);
    }
    if examples::all("status").iter().flatten().any(|w| w.to_lowercase() == low) {
        return Some(Status);
    }
    if is_person(s) {
        return Some(Person);
    }
    (low.contains("lorem ipsum") || low.contains("dolor sit amet")).then_some(if words(s) > 8 { About } else { Title })
}
fn of_name(name: &str) -> Option<Kind> {
    let low = name.to_lowercase();
    let all: Vec<&str> = low.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty() && !w.bytes().all(|b| b.is_ascii_digit())).collect();
    let is = |w: &str| all.contains(&w) || w.chars().count() >= 5 && all.iter().any(|a| a.starts_with(w)) || !w.is_ascii() && w.chars().count() < 5 && low.contains(w) && w.chars().any(|c| c > '\u{2fff}');
    // `Name` alone is someone's; beside another word, that word says what is named.
    let named = NAMED.iter().find(|n| n.1.split(' ').any(is)).map(|n| n.0);
    named.or_else(|| (!all.is_empty() && all.iter().all(|w| NAME.contains(&format!(" {w} "))) && !all.iter().all(|w| matches!(*w, "text" | "label"))).then_some(Person))
}

/// What a text layer holds; `None` for a label, such as a button's. A layer named for what it holds says so
/// even when its text does not. `name` is empty when nobody named it.
pub fn kind_of(text: &str, name: &str) -> Option<Kind> {
    let s = text.trim();
    if s.is_empty() || s.len() > 2000 {
        return None;
    }
    if let Some(k) = of_text(s) {
        return Some(k);
    }
    let k = of_name(name).filter(|_| name.trim() != s)?;
    // A long text tells something, whatever its layer is called. One without a figure is no day.
    match k {
        Review | About => Some(k),
        _ if words(s) > 8 => Some(About),
        Date | Phone => None,
        k => Some(k),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_says_what_it_holds() {
        let all: &[(&str, &str, Option<Kind>)] = &[
            ("ada@site.org", "", Some(Email)),
            ("@ada.b", "", Some(Username)),
            ("www.site.org/x", "", Some(Url)),
            ("northwind.io/pricing", "", Some(Url)),
            ("e.g. this", "", None),
            ("$49.00", "", Some(Price)),
            ("49,90 €", "", Some(Price)),
            ("$49/mo", "", Some(Price)),
            ("CA$ 1,290", "", Some(Price)),
            ("EUR 12", "", Some(Price)),
            ("1 290 zł", "", Some(Price)),
            ("3200円", "", Some(Price)),
            ("from $12", "", None),
            ("$10–$20", "", None),
            ("12 reviews", "", Some(Count)),
            ("1,204", "", Some(Count)),
            ("1.2k", "", Some(Count)),
            ("(12)", "", Some(Count)),
            ("99+", "", Some(Count)),
            ("12件", "", Some(Count)),
            ("1 204 567", "", Some(Count)),
            ("2026", "", None),
            ("01", "", None),
            ("3D", "", None),
            ("4.8/5", "", Some(Rating)),
            ("4 stars", "", Some(Rating)),
            ("★★★★☆", "", Some(Stars)),
            ("+12%", "", Some(Percent)),
            ("−3,5 %", "", Some(Percent)),
            ("2 days ago", "", Some(Ago)),
            ("vor 3 Tagen", "", Some(Ago)),
            ("il y a 3 h", "", Some(Ago)),
            ("5分前", "", Some(Ago)),
            ("5 min", "", Some(Ago)),
            ("Yesterday", "", Some(Ago)),
            ("Yesterday, 14:30", "", Some(Ago)),
            ("Hier klicken", "", None),
            ("Today’s menu", "", None),
            ("Mar 3, 2026", "", Some(Date)),
            ("14:30", "", Some(Time)),
            ("2:05 PM", "", Some(Time)),
            ("9h30", "", Some(Time)),
            ("+33 6 12 34 56 78", "", Some(Phone)),
            ("555-0199", "", Some(Phone)),
            ("(415) 555 0134", "", Some(Phone)),
            ("#10234", "", Some(Code)),
            ("#design", "", None),
            ("Sarah Connor", "", Some(Person)),
            ("佐藤 美咲", "", Some(Person)),
            ("Add to cart", "", None),
            ("Sign In", "", None),
            ("Step 2 of 4", "", None),
            ("iPhone 15", "", None),
            ("Full name", "", Some(Person)),
            ("In review", "", Some(Status)),
            ("En attente", "", Some(Status)),
            ("Lorem ipsum", "", Some(Title)),
            ("Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do", "", Some(About)),
            ("Blue mug", "Product name", Some(Title)),
            ("Blue mug", "Name", Some(Person)),
            ("Blue mug", "File name", None),
            ("Blue mug", "Label", None),
            ("Hello there", "Badge", Some(Status)),
            ("Some very long text that goes on for more than eight words", "Company", Some(About)),
            ("Soon", "Date", None),
            ("Garage", "Stage", None),
            ("Paris", "City", Some(City)),
            ("青いマグ", "商品名", Some(Title)),
        ];
        for (s, name, k) in all {
            assert_eq!(kind_of(s, name), *k, "{s} named {name:?}")
        }
    }
}
