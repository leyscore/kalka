// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The tokens of Penpot and Tokens Studio, told the way Kalka reads those of any other: the sums they are made of worked out,
//! with their units, and the sets that take each other's place put together as the modes of one collection.
use serde_json::{Map, Value, json};
use std::collections::{HashMap, HashSet};

fn items(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], |a| a)
}
fn word<'v>(v: &'v Value, key: &str) -> &'v str {
    v[key].as_str().unwrap_or("")
}
/// `Semi Bold`, as a number.
fn weight_of(s: &str) -> Value {
    let s = s.to_ascii_lowercase().replace([' ', '-'], "");
    if s.parse::<f64>().is_ok() {
        return s.into();
    }
    const NAMES: [(&str, u32); 10] = [("extrabold", 800), ("ultrabold", 800), ("semibold", 600), ("demibold", 600), ("extralight", 200), ("thin", 100), ("light", 300), ("medium", 500), ("black", 900), ("bold", 700)];
    NAMES.iter().find(|n| s.contains(n.0)).map_or(400, |n| n.1).into()
}

/// The same tokens as [`plain`] tells them, when a file says them in the way of these tools.
pub(super) fn of_file(mut file: Value) -> Value {
    let mut theirs = false;
    dollars(&mut file, &mut theirs, 0);
    let has_sets = !items(&file["$metadata"]["tokenSetOrder"]).is_empty() || !items(&file["$themes"]).is_empty();
    if !theirs {
        return file;
    }
    // The file of one set has no name for it.
    plain(&if has_sets { file } else { json!({ "Tokens": file }) }).0
}
/// Writes `$value` for `value`, which older files say, and sees if a kind is one of these tools.
fn dollars(v: &mut Value, theirs: &mut bool, depth: usize) {
    let Some(o) = v.as_object_mut().filter(|_| depth < DEEP) else { return };
    if !o.contains_key("$value") && o.get("type").is_some_and(Value::is_string) && o.get("value").is_some_and(|v| !v.is_null()) {
        for (old, new) in [("value", "$value"), ("type", "$type"), ("description", "$description")] {
            if let Some(x) = o.remove(old) {
                o.insert(new.into(), x);
            }
        }
        *theirs = true
    }
    if let Some(value) = o.get("$value") {
        let kind = o.get("$type").and_then(Value::as_str).unwrap_or("");
        let is_sum = value.as_str().is_some_and(|s| s.contains('{') && alias(s).is_none());
        *theirs |= is_sum && is(kind).is_some_and(|k| !matches!(k, Is::Color | Is::Family));
        *theirs |= matches!(kind, "sizing" | "spacing" | "borderRadius" | "borderWidth" | "fontSizes" | "fontWeights" | "fontFamilies" | "letterSpacing" | "lineHeights" | "opacity" | "rotation");
        return;
    }
    o.iter_mut().filter(|k| !k.0.starts_with('$')).for_each(|(_, v)| dollars(v, theirs, depth + 1))
}

/// How deep groups, sums and references go.
const DEEP: usize = 32;

/// What a token is worth something as.
#[derive(Clone, Copy, PartialEq)]
enum Is {
    Color,
    Length,
    /// A number without a unit.
    Plain,
    Weight,
    Family,
}
fn is(kind: &str) -> Option<Is> {
    Some(match kind {
        "color" => Is::Color,
        "dimension" | "sizing" | "spacing" | "borderRadius" | "borderWidth" | "strokeWidth" | "fontSizes" | "fontSize" | "letterSpacing" => Is::Length,
        "number" | "opacity" | "lineHeights" | "rotation" => Is::Plain,
        "fontWeights" | "fontWeight" => Is::Weight,
        "fontFamilies" | "fontFamily" => Is::Family,
        // Shadows and the letters of a text say several things at once: no variable is one.
        _ => return None,
    })
}

struct Token<'v> {
    path: String,
    is: Is,
    v: &'v Value,
}
struct Set<'v> {
    name: &'v str,
    on: bool,
    tokens: Vec<Token<'v>>,
    by: HashMap<String, usize>,
}

/// A mode of a collection, and the set it comes from.
#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    pub collection: String,
    pub mode: String,
    pub on: bool,
}
/// The tokens as sets named `Collection/Mode`, and what each was, the last to have its say last.
pub fn plain(file: &Value) -> (Value, Vec<Place>) {
    let (about, themes) = (&file["$metadata"], items(&file["$themes"]));
    let on: HashSet<&str> = items(&about["activeSets"]).iter().filter_map(Value::as_str).collect();
    let order: Vec<&str> = items(&about["tokenSetOrder"]).iter().filter_map(Value::as_str).collect();
    let mut sets: Vec<Set> = file.as_object().into_iter().flatten().filter(|s| !s.0.starts_with('$')).map(|(name, v)| read_set(name, v, on.contains(&**name))).collect();
    sets.sort_by_key(|s| order.iter().position(|o| *o == s.name));

    // Sets that say the same names and are never on together are the modes of one collection.
    let mut groups: Vec<Vec<usize>> = vec![];
    for i in 0..sets.len() {
        match groups.iter_mut().find(|g| g.iter().all(|j| takes_place(&sets[*j], &sets[i], themes))) {
            Some(g) => g.push(i),
            None => groups.push(vec![i]),
        }
    }
    let mut places: Vec<Option<Place>> = sets.iter().map(|_| None).collect();
    let mut taken = HashSet::new();
    for g in &groups {
        let first = sets[g[0]].name;
        let last = |s: &str| s.rsplit('/').next().unwrap_or(s).to_string();
        let folder = |s: &str| s.rsplit_once('/').map(|s| s.0.to_string());
        let named = if g.len() == 1 {
            first.to_string()
        } else {
            let theirs = themes.iter().filter(|t| !word(t, "group").is_empty() && turned_on(t, first)).find(|t| !turned_on(t, sets[g[1]].name));
            theirs.map(|t| word(t, "group").to_string()).or_else(|| folder(first)).unwrap_or_else(|| first.to_string())
        };
        let named = named.replace('/', " ");
        let mut collection = named.clone();
        for n in 2.. {
            if taken.insert(collection.clone()) {
                break;
            }
            collection = format!("{named} {n}")
        }
        let short: HashSet<String> = g.iter().map(|i| last(sets[*i].name)).collect();
        for i in g {
            let own = sets[*i].name;
            let mode = if g.len() == 1 { "Mode 1".into() } else if short.len() == g.len() { last(own) } else { own.replace('/', " ") };
            places[*i] = Some(Place { collection: collection.clone(), mode, on: sets[*i].on })
        }
    }
    let places: Vec<Place> = places.into_iter().flatten().collect();

    let mut sums = Sums { sets: &sets, known: HashMap::new() };
    let mut out = Map::new();
    out.insert("$metadata".into(), json!({}));
    for (i, (s, p)) in sets.iter().zip(&places).enumerate() {
        let mut to = json!({});
        for t in &s.tokens {
            if let Some(mut v) = sums.told(i, t) {
                let about = word(t.v, "$description");
                if !about.is_empty() {
                    v["$description"] = about.into()
                }
                put(&mut to, &t.path, v)
            }
        }
        out.insert(format!("{}/{}", p.collection, p.mode), to);
    }
    (out.into(), places)
}

fn read_set<'v>(name: &'v str, v: &'v Value, on: bool) -> Set<'v> {
    let mut s = Set { name, on, tokens: vec![], by: HashMap::new() };
    let mut todo = vec![(String::new(), v, 0)];
    while let Some((path, v, depth)) = todo.pop() {
        let Some(o) = v.as_object().filter(|_| depth < DEEP) else { continue };
        if !v["$value"].is_null() {
            if let Some(is) = is(word(v, "$type")).filter(|_| !path.is_empty()) {
                s.by.insert(path.clone(), s.tokens.len());
                s.tokens.push(Token { path, is, v })
            }
            continue;
        }
        todo.extend(o.iter().rev().filter(|k| !k.0.starts_with('$')).map(|(k, v)| (if path.is_empty() { k.clone() } else { format!("{path}.{k}") }, v, depth + 1)))
    }
    s
}
fn turned_on(theme: &Value, set: &str) -> bool {
    matches!(word(&theme["selectedTokenSets"], set), "enabled" | "source")
}
fn takes_place(a: &Set, b: &Set, themes: &[Value]) -> bool {
    let shared = a.by.keys().filter(|k| b.by.contains_key(*k)).count();
    if a.on && b.on || shared == 0 || shared * 2 < a.by.len().min(b.by.len()) {
        return false;
    }
    let folder = |s: &Set| s.name.rsplit_once('/').map(|s| s.0.to_string());
    if folder(a).is_some() && folder(a) == folder(b) {
        return true;
    }
    let only = |x: &str, y: &str| themes.iter().filter(|t| turned_on(t, x) && !turned_on(t, y)).map(|t| word(t, "group")).collect::<HashSet<_>>();
    !only(a.name, b.name).is_disjoint(&only(b.name, a.name))
}
/// Puts a token in the groups its name has.
fn put(to: &mut Value, path: &str, v: Value) {
    let mut at = to;
    for k in path.split('.') {
        let Some(o) = at.as_object_mut() else { return };
        at = o.entry(k).or_insert_with(|| json!({}))
    }
    *at = v
}

/// What the tokens come to, each worked out once.
struct Sums<'s, 'v> {
    sets: &'s [Set<'v>],
    known: HashMap<(usize, usize, usize), Option<(f64, bool)>>,
}
impl<'s, 'v> Sums<'s, 'v> {
    /// The token that a name is, said in a set: its own, else that of the last set in use, else any.
    fn find(&self, set: usize, path: &str) -> Option<(usize, usize)> {
        let has = |i: usize| self.sets[i].by.get(path).map(|t| (i, *t));
        let all = || (0..self.sets.len()).rev();
        has(set).or_else(|| all().filter(|i| self.sets[*i].on).find_map(has)).or_else(|| all().find_map(has))
    }
    fn told(&mut self, set: usize, t: &Token) -> Option<Value> {
        let v = &t.v["$value"];
        let kind = match t.is {
            Is::Color => "color",
            Is::Family => "fontFamily",
            Is::Length => "dimension",
            Is::Plain | Is::Weight => "number",
        };
        // What it says of another one stays said, when that one is of its kind.
        if let Some(to) = v.as_str().and_then(alias)
            && let Some((s, i)) = self.find(set, to)
            && self.sets[s].tokens[i].is == t.is
            && (s, i) != (set, self.sets[set].by[&t.path])
        {
            return Some(json!({ "$type": kind, "$value": format!("{{{to}}}"), "$extensions": unit(t.is) }));
        }
        let v = match t.is {
            Is::Color => {
                let s = v.as_str()?.trim();
                kalka_style::color::Rgba::parse(s)?;
                s.into()
            }
            Is::Family => v.clone(),
            Is::Weight if v.as_str().is_some_and(|s| !s.contains('{')) => weight_of(v.as_str()?),
            _ => {
                let (n, share) = self.sum(set, v, 0)?;
                match t.is {
                    Is::Length => json!({ "value": n, "unit": if share { "%" } else { "px" } }),
                    _ => json!(if share { n / 100.0 } else { n }),
                }
            }
        };
        Some(json!({ "$type": kind, "$value": v, "$extensions": unit(t.is) }))
    }
    /// A number, and whether it is a share in hundredths.
    fn sum(&mut self, set: usize, v: &Value, depth: usize) -> Option<(f64, bool)> {
        if let Some(n) = v.as_f64() {
            return Some((n, false));
        }
        let s = v.as_str().or_else(|| v.as_array()?.first()?.as_str())?;
        let mut r = Reader { s: s.as_bytes(), at: 0, set, sums: self, share: false, depth };
        let n = r.add()?;
        r.space();
        (r.at == s.len() && n.is_finite() && n.abs() < 1e9).then_some((n, r.share))
    }
    fn worth(&mut self, set: usize, path: &str, depth: usize) -> Option<(f64, bool)> {
        let (s, i) = self.find(set, path).filter(|_| depth < DEEP)?;
        let key = (set, s, i);
        if let Some(n) = self.known.get(&key) {
            return *n;
        }
        // One that comes back to itself is worth nothing.
        self.known.insert(key, None);
        let sets = self.sets;
        let n = self.sum(set, &sets[s].tokens[i].v["$value"], depth + 1);
        self.known.insert(key, n);
        n
    }
}
fn unit(is: Is) -> Value {
    if matches!(is, Is::Plain | Is::Weight) { json!({ "design.kalka": { "unit": "none" } }) } else { json!({}) }
}
/// The name in `{name}`, alone.
fn alias(s: &str) -> Option<&str> {
    s.trim().strip_prefix('{')?.strip_suffix('}').filter(|s| !s.contains(['{', '}'])).map(str::trim)
}

/// Reads a sum: `round({a} * 1.5) + 2`.
struct Reader<'r, 's, 'v> {
    s: &'r [u8],
    at: usize,
    set: usize,
    sums: &'r mut Sums<'s, 'v>,
    share: bool,
    depth: usize,
}
impl Reader<'_, '_, '_> {
    fn space(&mut self) {
        while self.s.get(self.at).is_some_and(u8::is_ascii_whitespace) {
            self.at += 1
        }
    }
    fn eat(&mut self, c: u8) -> bool {
        self.space();
        let is = self.s.get(self.at) == Some(&c);
        self.at += usize::from(is);
        is
    }
    fn add(&mut self) -> Option<f64> {
        let mut n = self.times()?;
        loop {
            if self.eat(b'+') {
                n += self.times()?
            } else if self.eat(b'-') {
                n -= self.times()?
            } else {
                return Some(n);
            }
        }
    }
    fn times(&mut self) -> Option<f64> {
        let mut n = self.power()?;
        loop {
            if self.eat(b'*') {
                n *= self.power()?
            } else if self.eat(b'/') {
                n /= self.power()?
            } else {
                return Some(n);
            }
        }
    }
    fn power(&mut self) -> Option<f64> {
        let n = self.one()?;
        if self.eat(b'^') { Some(n.powf(self.deeper(Self::power)?)) } else { Some(n) }
    }
    fn deeper(&mut self, f: impl Fn(&mut Self) -> Option<f64>) -> Option<f64> {
        if self.depth >= DEEP * 2 {
            return None;
        }
        self.depth += 1;
        let n = f(self);
        self.depth -= 1;
        n
    }
    fn word(&mut self, of: impl Fn(u8) -> bool) -> &str {
        let from = self.at;
        while self.s.get(self.at).is_some_and(|c| of(*c)) {
            self.at += 1
        }
        std::str::from_utf8(&self.s[from..self.at]).unwrap_or("")
    }
    fn one(&mut self) -> Option<f64> {
        if self.eat(b'-') {
            return Some(-self.deeper(Self::one)?);
        }
        if self.eat(b'(') {
            let n = self.deeper(Self::add)?;
            return self.eat(b')').then_some(n);
        }
        if self.eat(b'{') {
            let name = self.word(|c| c != b'}').trim().to_string();
            let (n, share) = self.sums.worth(self.set, &name, self.depth)?;
            self.share |= share;
            return self.eat(b'}').then_some(n);
        }
        let called = self.word(|c| c.is_ascii_alphabetic()).to_ascii_lowercase();
        if !called.is_empty() {
            let mut all = vec![];
            if !self.eat(b'(') {
                return None;
            }
            loop {
                all.push(self.deeper(Self::add)?);
                if self.eat(b')') {
                    break;
                }
                if !self.eat(b',') {
                    return None;
                }
            }
            let (a, b) = (all[0], all.get(1).copied());
            return Some(match &*called {
                "round" => {
                    let to = 10f64.powf(b.unwrap_or(0.0).clamp(0.0, 9.0).trunc());
                    // Halves go up, as in the scripts Penpot works them out with.
                    (a * to + 0.5).floor() / to
                }
                "ceil" => a.ceil(),
                "floor" => a.floor(),
                "abs" => a.abs(),
                "sqrt" => a.sqrt(),
                "exp" => a.exp(),
                "log" => b.map_or(a.ln(), |b| a.log(b)),
                "pow" => a.powf(b?),
                "min" => all.into_iter().fold(f64::INFINITY, f64::min),
                "max" => all.into_iter().fold(f64::NEG_INFINITY, f64::max),
                _ => return None,
            });
        }
        let n: f64 = self.word(|c| c.is_ascii_digit() || c == b'.').parse().ok()?;
        for (unit, to) in [("px", 1.0), ("rem", 16.0), ("%", 1.0), ("deg", 1.0)] {
            if self.s[self.at..].starts_with(unit.as_bytes()) {
                self.at += unit.len();
                self.share |= unit == "%";
                return Some(n * to);
            }
        }
        Some(n)
    }
}
