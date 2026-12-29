// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The person's own data: rows of CSV or JSON, the column each text shows, and a list that takes an item for
//! each row.
use crate::fill::dressed;
use crate::kind::{Kind, kind_of};
use crate::slots::{given, is_hidden, is_locked, lists, shape};
use kalka_doc::{Doc, Id, Kind as DocKind, NONE, name, px, px_text};
use serde_json::Value;
use std::collections::HashMap;

/// The most rows a list takes.
pub const MOST_ROWS: usize = 200;
/// Past it, columns are left out: something else than a table was read.
const MOST_COLUMNS: usize = 200;
/// The most that is read: past it, it is no data for a design.
pub const MOST_BYTES: usize = 5 << 20;

/// Each row has a cell for each column. Only the first [`MOST_ROWS`] are kept.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Table {
    pub columns: Vec<String>,
    pub rows: Vec<Vec<String>>,
    /// How many rows there were.
    pub count: usize,
}
impl Table {
    /// JSON, or CSV whose first row names the columns.
    pub fn read(source: &str) -> Option<Table> {
        let s = source.trim_start_matches('\u{feff}').trim();
        if s.len() > MOST_BYTES {
            return None;
        }
        let mut t = if s.starts_with(['[', '{']) { Table::json(s)? } else { Table::csv(s)? };
        t.columns.truncate(MOST_COLUMNS);
        let n = t.columns.len();
        t.rows.iter_mut().for_each(|r| r.resize(n, String::new()));
        (n > 0 && !t.rows.is_empty()).then_some(t)
    }
    fn json(s: &str) -> Option<Table> {
        /// The answer itself when it is a list of things, else the first list in it.
        fn records(v: &Value, deep: usize) -> Option<&Vec<Value>> {
            match v {
                Value::Array(a) => a.iter().any(Value::is_object).then_some(a),
                Value::Object(o) if deep < 3 => o.values().find_map(|v| records(v, deep + 1)),
                _ => None,
            }
        }
        let v: Value = serde_json::from_str(s).ok()?;
        let mut t = Table::default();
        let mut places = HashMap::new();
        for r in records(&v, 0).map_or(std::slice::from_ref(&v), |v| v).iter().filter(|r| r.is_object()) {
            t.count += 1;
            if t.rows.len() < MOST_ROWS {
                let mut row = vec![];
                t.take(&mut places, &mut row, "", r, 0);
                t.rows.push(row)
            }
        }
        Some(t)
    }
    /// What is in another thing is named by both, as `author.name`; a list of words is one cell.
    fn take(&mut self, places: &mut HashMap<String, usize>, row: &mut Vec<String>, before: &str, v: &Value, deep: usize) {
        let cell = |v: &Value| match v {
            Value::Null => Some(String::new()),
            Value::String(s) => Some(s.clone()),
            Value::Bool(_) | Value::Number(_) => Some(v.to_string()),
            _ => None,
        };
        for (key, v) in v.as_object().into_iter().flatten() {
            let name = if before.is_empty() { key.clone() } else { format!("{before}.{key}") };
            let words = match v {
                Value::Array(a) => a.iter().map(cell).collect::<Option<Vec<_>>>().map(|a| a.join(", ")),
                v => cell(v),
            };
            match words {
                Some(w) => {
                    let at = places.get(&name).copied().unwrap_or(self.columns.len());
                    if at >= MOST_COLUMNS {
                        continue;
                    }
                    if at == self.columns.len() {
                        self.columns.push(name.clone());
                        places.insert(name, at);
                    }
                    if row.len() <= at {
                        row.resize(at + 1, String::new())
                    }
                    row[at] = w
                }
                None if deep < 4 => self.take(places, row, &name, v, deep + 1),
                None => {}
            }
        }
    }
    fn csv(s: &str) -> Option<Table> {
        let head = s.lines().next()?;
        // Between cells is what the first line has the most of.
        let mark = [',', ';', '\t', '|'].into_iter().rev().max_by_key(|m| head.matches(*m).count())?;
        let (mut lines, mut line, mut cell, mut quoted) = (vec![], vec![], String::new(), false);
        let mut all = s.chars().chain(['\n']).peekable();
        while let Some(c) = all.next() {
            // A quote nobody closed ends with the file.
            let last = all.peek().is_none();
            match c {
                '"' if quoted && all.peek() == Some(&'"') => cell.extend(all.next()),
                '"' if quoted => quoted = false,
                c if quoted && !last => cell.push(c),
                '"' if cell.trim().is_empty() => {
                    cell.clear();
                    quoted = true
                }
                c if c == mark => line.push(std::mem::take(&mut cell).trim().to_string()),
                '\n' => {
                    line.push(std::mem::take(&mut cell).trim().to_string());
                    let line = std::mem::take(&mut line);
                    if line.iter().any(|c| !c.is_empty()) {
                        lines.push(line)
                    }
                }
                '\r' => {}
                c => cell.push(c),
            }
        }
        let mut lines = lines.into_iter();
        let columns: Vec<String> = lines.next()?.into_iter().enumerate().map(|(i, c)| if c.is_empty() { (i + 1).to_string() } else { c }).collect();
        let rows: Vec<Vec<String>> = lines.collect();
        let count = rows.len();
        Some(Table { columns, rows: rows.into_iter().take(MOST_ROWS).collect(), count })
    }
}

/// A text the data can fill, at the same place in every item.
#[derive(Clone, Debug, PartialEq)]
pub struct Field {
    /// What the person called it; empty when nobody did.
    pub name: String,
    pub text: String,
    kind: Option<Kind>,
}
impl Field {
    /// How it says a cell: a price keeps its sign, a date its order.
    pub fn says(&self, cell: &str, language: usize) -> String {
        dressed(cell, &self.text, &self.name, language)
    }
}
/// Where data goes: the items that take a row each, and the texts of each.
#[derive(Clone, Debug, PartialEq)]
pub struct Target {
    pub items: Vec<Id>,
    pub fields: Vec<Field>,
    /// More items can be added after the last.
    pub grows: bool,
}

/// The texts of an item that are no label.
fn fields(d: &Doc, item: Id) -> Vec<Id> {
    let is_label = |t: &Id| d.up(*t).take_while(|u| *u != item).any(|u| matches!(d.node(u).tag(), "button" | "label"));
    let mut out: Vec<Id> = vec![];
    // Words beside other layers are in no text of their own: they are filled as well.
    fn into(d: &Doc, id: Id, out: &mut Vec<Id>) {
        if is_hidden(d, id) || matches!(d.node(id).tag(), "svg" | "style" | "script" | "textarea" | "select") {
        } else if d.is_text_layer(id) {
            out.push(id)
        } else {
            for c in d.children(id) {
                match d.node(c).kind() {
                    DocKind::Text if !d.node(c).text().trim().is_empty() => out.push(c),
                    DocKind::Element if d.is_layer(c) => into(d, c, out),
                    _ => {}
                }
            }
        }
    }
    into(d, item, &mut out);
    out.retain(|t| !is_label(t));
    out
}
/// The list with the most items; those that were hidden for lack of a row are of it.
fn largest(d: &Doc, id: Id, best: &mut Vec<Id>) {
    if is_hidden(d, id) || d.is_text_layer(id) {
        return;
    }
    for g in lists(d, id, true) {
        if g.len() > best.len() {
            *best = g
        }
    }
    d.layers(id).for_each(|c| largest(d, c, best))
}

impl Target {
    pub fn of(d: &Doc, picked: &[Id]) -> Option<Target> {
        let picked: Vec<Id> = picked.iter().copied().filter(|i| d.has(*i) && d.is_layer(*i)).collect();
        let first = *picked.first()?;
        let own = shape(d, first);
        let mut items = vec![];
        if picked.len() > 1 && picked.iter().all(|i| shape(d, *i) == own) {
            items = picked.clone()
        } else {
            picked.iter().for_each(|i| largest(d, *i, &mut items));
            if items.is_empty() {
                items.push(first)
            }
        }
        let home = d.parent(items[0]);
        // What a component's copy holds is said by the component.
        let grows = !d.is_artboard(items[0]) && home.is_none_or(|h| kalka_parts::instance_of(d, h).is_none()) && items.iter().all(|i| d.parent(*i) == home) && (items.len() > 1 || !picked.contains(&items[0]));
        let fields: Vec<Field> = fields(d, items[0])
            .into_iter()
            .map(|t| {
                let (name, text) = (given(d, t).trim().to_string(), d.text_of(t).trim().to_string());
                Field { kind: kind_of(&text, &name), name: if name == text { String::new() } else { name }, text }
            })
            .collect();
        (!fields.is_empty()).then_some(Target { items, fields, grows })
    }

    /// The column each text shows; `None` for one that stays as it is. A column is shown once.
    pub fn columns(&self, t: &Table) -> Vec<Option<usize>> {
        let mut all = vec![];
        for (f, field) in self.fields.iter().enumerate() {
            for (c, column) in t.columns.iter().enumerate() {
                let one = t.rows.iter().map(|r| r[c].as_str()).find(|s| !s.is_empty()).unwrap_or_default();
                all.push((fits(field, column, one), f, c))
            }
        }
        all.sort_by_key(|a| (-a.0, a.1, a.2));
        let mut out = vec![None; self.fields.len()];
        for (_, f, c) in all.into_iter().take_while(|a| a.0 > 2) {
            if out[f].is_none() && !out.contains(&Some(c)) {
                out[f] = Some(c)
            }
        }
        out
    }

    /// Fills the items in one step of undo. Those past the last row are hidden, and as many are added as rows
    /// are left. Gives how many layers changed.
    pub fn fill(&self, d: &mut Doc, t: &Table, columns: &[Option<usize>], language: usize) -> usize {
        let rows = &t.rows;
        let mut items: Vec<Id> = self.items.iter().copied().filter(|i| d.has(*i) && d.page_of(*i).is_some()).collect();
        if items.is_empty() || rows.is_empty() {
            return 0;
        }
        let mut done = 0;
        d.begin("Fill with your data");
        if self.grows {
            let had = items.len();
            let two = [items[had.saturating_sub(2)], items[had - 1]];
            for n in 1..=rows.len().saturating_sub(had) {
                items.push(one_more(d, two, items[items.len() - 1], n));
                done += 1
            }
        }
        for (i, item) in items.into_iter().enumerate() {
            if is_locked(d, item) {
                continue;
            }
            let hidden = d.has_attr(item, name::HIDDEN);
            let Some(row) = rows.get(i) else {
                // One item stays, to be filled again.
                if !hidden && i > 0 {
                    d.set_attr(item, name::HIDDEN, "");
                    done += 1
                }
                continue;
            };
            if hidden {
                d.remove_attr(item, name::HIDDEN);
                done += 1
            }
            for ((id, f), c) in fields(d, item).into_iter().zip(&self.fields).zip(columns) {
                let Some(cell) = c.and_then(|c| row.get(c)) else { continue };
                let new = f.says(cell, language);
                if new != d.text_of(id).trim() && !is_locked(d, id) {
                    d.set_words(id, &new);
                    done += 1
                }
            }
        }
        d.commit();
        done
    }
}

/// Another item after `after`, as far on as the last two are apart where nothing lays them out.
fn one_more(d: &mut Doc, [before, last]: [Id; 2], after: Id, n: usize) -> Id {
    let made = if kalka_parts::is_component(d, last) { kalka_parts::make_instance(d, last) } else { None };
    let new = made.unwrap_or_else(|| d.copy(last));
    if d.has_attr(new, name::HIDDEN) {
        d.remove_attr(new, name::HIDDEN)
    }
    let (home, next) = (d.parent(last).unwrap_or(NONE), d.next(after).unwrap_or(NONE));
    d.insert(new, home, next);
    if d.look(last, "position") == "absolute" {
        for side in ["left", "top"] {
            if let (Some(a), Some(b)) = (px(&d.look(before, side)), px(&d.look(last, side))) {
                d.set_style(new, side, &px_text(b + (b - a) * n as f32))
            }
        }
    }
    new
}

/// `Unit Price`, `unitPrice` and `unit_price` are ` unit price `.
fn flat(s: &str) -> String {
    let mut out = String::from(" ");
    let mut was_small = false;
    for c in s.chars() {
        if c.is_uppercase() && was_small || !c.is_alphanumeric() && !out.ends_with(' ') {
            out.push(' ')
        }
        was_small = c.is_lowercase();
        if c.is_alphanumeric() {
            out.extend(c.to_lowercase())
        }
    }
    out.trim_end().to_string() + " "
}
/// Words in the name of a column that say what it holds.
fn said_by(k: Kind) -> &'static str {
    match k {
        Kind::Person => "name author user customer client owner member seller nom auteur nombre nome autor имя автор 名前 氏名 姓名 作者",
        Kind::Email => "email mail courriel correo メール 邮箱",
        Kind::Url => "url link lien website site href web",
        Kind::Username => "handle username login pseudo",
        Kind::Phone => "phone tel mobile telephone téléphone telefon teléfono 電話 电话",
        Kind::Code => "id code ref reference number order sku",
        Kind::Price => "price prix amount montant cost total tarif preis precio prezzo cena цена 価格 价格",
        Kind::Percent => "percent rate ratio change taux growth",
        Kind::Rating | Kind::Stars => "rating score stars star note étoiles bewertung",
        Kind::Date | Kind::Ago => "date created updated published at on day jour datum fecha data дата 日付 日期",
        Kind::Time => "time heure hour uhrzeit hora ora",
        Kind::Count => "count quantity qty stock likes views followers comments reviews nombre menge cantidad",
        Kind::Company => "company entreprise société organization organisation brand marque vendor firma empresa 会社 公司",
        Kind::Job => "role job position poste fonction occupation puesto cargo",
        Kind::City => "city ville location lieu address adresse country pays stadt ciudad città 都市 城市",
        Kind::Status => "status statut state état stage tag estado stato",
        Kind::Title => "title titre name nom product produit label heading subject sujet titel título nombre titolo 商品名 タイトル 标题",
        Kind::About => "description desc summary résumé excerpt body content contenu text about bio details beschreibung descripción",
        Kind::Review => "review avis comment commentaire feedback quote testimonial body text",
    }
}
/// How well a column goes with a text: by the name of the layer, by what the text holds, and by what the
/// column does.
fn fits(f: &Field, column: &str, one: &str) -> i32 {
    let (layer, said, column, end) = (flat(&f.name), flat(&f.text), flat(column), flat(column.rsplit('.').next().unwrap_or(column)));
    let mut n = 0;
    if layer.len() > 2 {
        if layer == end || layer == column {
            n += 6
        } else if end.split_whitespace().any(|w| w.chars().count() > 1 && layer.contains(&format!(" {w} "))) {
            n += 2
        }
    }
    if said == end || said == column {
        n += 3
    }
    let Some(k) = f.kind else { return n };
    let has = |s: &str| said_by(k).split(' ').any(|w| s.contains(&format!(" {w} ")));
    n += if has(&end) { 4 } else if has(&column) { 2 } else { 0 };
    if one.is_empty() {
        return n;
    }
    let looks = kind_of(one, "");
    let is_bare = one.trim().parse::<f64>().is_ok();
    n + match k {
        _ if looks == Some(k) => 2,
        Kind::Date | Kind::Ago if looks == Some(Kind::Date) || crate::day::read(one).is_some() => 3,
        k if k.is_number() && is_bare => 1,
        k if k.is_number() => -3,
        _ if is_bare || looks == Some(Kind::Date) || crate::day::read(one).is_some() => -3,
        _ => 0,
    }
}
