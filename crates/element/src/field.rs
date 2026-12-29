// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Form fields: their type, what is typed in them, the choices of a drop-down.
use crate::{attr, collapsed, elements, flag, has, say, tag_of, within};
use kalka_doc::{Doc, Id, NONE, Name};

/// One choice of a drop-down.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Choice {
    pub id: Id,
    pub label: String,
    pub chosen: bool,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Field {
    pub id: Id,
    pub tag: &'static str,
    /// The type of an input or a button, the one it has when it names none included; `""` for the others.
    pub kind: String,
    /// What a person finds typed in it; for a button, what it says.
    pub value: String,
    /// The choices of a drop-down, those in groups too.
    pub choices: Vec<Choice>,
}

/// Which settings a field has.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct FieldHas {
    pub button: bool,
    pub ticked: bool,
    pub placeholder: bool,
    pub value: bool,
    pub range: bool,
    pub required: bool,
    pub choices: bool,
}

pub enum FieldEdit {
    /// `None` takes the attribute away; an empty one switches on those that say nothing.
    Attribute(&'static str, Option<String>),
    Value(String),
    Ticked(bool),
    Choose(Id),
    Remove(Id),
    Rename(Id, String),
    Add(String),
    /// Puts a choice where another is, those between them moving along.
    Move(Id, usize),
}

/// The types an input can have, with the words for them.
const INPUTS: [(&str, &str); 14] = [("text", "Text"), ("email", "Email"), ("password", "Password"), ("number", "Number"), ("tel", "Phone"), ("url", "URL"), ("search", "Search"), ("date", "Date"), ("time", "Time"), ("checkbox", "Checkbox"), ("radio", "Radio"), ("range", "Range"), ("color", "Color"), ("file", "File")];
const BUTTONS: [(&str, &str); 3] = [("submit", "Submit"), ("reset", "Reset"), ("button", "Button")];

fn choices_of(d: &Doc, id: Id) -> Vec<Choice> {
    let all = within(d, id, "option");
    let many = has(d, id, "multiple");
    // The last one the page chooses wins, and the first that can be chosen shows when it chooses none.
    let shown = all.iter().rfind(|o| has(d, **o, "selected")).or_else(|| all.iter().find(|o| !has(d, **o, "disabled"))).copied();
    let label = |o: Id| Some(attr(d, o, "label")).filter(|l| !l.is_empty()).map_or_else(|| collapsed(&d.text_of(o)), Into::into);
    all.iter().map(|o| Choice { id: *o, label: label(*o), chosen: if many { has(d, *o, "selected") } else { Some(*o) == shown } }).collect()
}

/// The form control an element is.
pub fn field_of(d: &Doc, id: Id) -> Option<Field> {
    let tag = tag_of(d, id);
    let usual = match tag {
        "input" => "text",
        "button" => "submit",
        "textarea" | "select" => "",
        _ => return None,
    };
    let said = if usual.is_empty() { String::new() } else { attr(d, id, "type").trim().to_ascii_lowercase() };
    let value = match tag {
        "input" => attr(d, id, "value").into(),
        "select" => String::new(),
        _ => d.text_of(id),
    };
    Some(Field { id, tag, kind: if said.is_empty() { usual.into() } else { said }, value, choices: if tag == "select" { choices_of(d, id) } else { vec![] } })
}

impl Field {
    pub fn is_button(&self) -> bool {
        self.tag == "button" || self.tag == "input" && BUTTONS.iter().any(|b| b.0 == self.kind)
    }
    /// The types it can change to, with their words; none for a text area or a drop-down.
    pub fn kinds(&self) -> Vec<(&str, &str)> {
        if !matches!(self.tag, "input" | "button") {
            return vec![];
        }
        let known: &[_] = if self.is_button() { &BUTTONS } else { &INPUTS };
        // One written by hand that is not in the list, such as `month`, still shows.
        let own = Some((self.kind.as_str(), self.kind.as_str())).filter(|k| !known.iter().any(|t| t.0 == k.0));
        own.into_iter().chain(known.iter().copied()).collect()
    }
    pub fn has(&self) -> FieldHas {
        let (input, area) = (self.tag == "input" && !self.is_button(), self.tag == "textarea");
        let is = |all: &[&str]| input && all.contains(&self.kind.as_str());
        FieldHas {
            button: self.is_button(),
            ticked: is(&["checkbox", "radio"]),
            placeholder: area || is(&["text", "email", "password", "number", "tel", "url", "search"]),
            // What a button says is typed on the canvas, and no page can fill in a file.
            value: area || self.tag == "input" && self.kind != "file",
            range: is(&["number", "range", "date", "time"]),
            required: !self.is_button() && !is(&["range", "color"]),
            choices: self.tag == "select",
        }
    }
}

/// Lets go of the other radio buttons that go by this one's name in its form.
fn let_go(d: &mut Doc, id: Id) {
    let named = attr(d, id, "name").to_string();
    if named.is_empty() {
        return;
    }
    let form = |d: &Doc, i: Id| d.up(i).skip(1).find(|u| tag_of(d, *u) == "form");
    let mine = form(d, id);
    let top = mine.or_else(|| d.artboard_of(id)).unwrap_or(id);
    let others: Vec<Id> = d.walk(top).filter(|o| *o != id && tag_of(d, *o) == "input" && has(d, *o, "checked") && attr(d, *o, "name") == named && attr(d, *o, "type").eq_ignore_ascii_case("radio") && form(d, *o) == mine).collect();
    for o in others {
        flag(d, o, "checked", false)
    }
}

fn write_value(d: &mut Doc, f: &Field, value: &str) {
    match f.tag {
        "textarea" => say(d, f.id, value),
        "input" => {
            // It has one line.
            let line = value.split(['\n', '\r']).filter(|p| !p.is_empty()).collect::<Vec<_>>().join(" ");
            if line != f.value {
                d.set_attr(f.id, Name::of("value"), &line)
            }
        }
        _ => {}
    }
}
fn rename(d: &mut Doc, choice: Id, label: &str) {
    if attr(d, choice, "label").is_empty() { say(d, choice, label) } else { d.set_attr(choice, Name::of("label"), label) }
}

pub fn edit_field(d: &mut Doc, id: Id, edit: FieldEdit) {
    let Some(f) = field_of(d, id) else { return };
    let mine = |c: Id| f.choices.iter().position(|k| k.id == c);
    match edit {
        FieldEdit::Attribute(name, Some(v)) => d.set_attr(id, Name::of(name), &v),
        FieldEdit::Attribute(name, None) => d.remove_attr(id, Name::of(name)),
        FieldEdit::Value(v) => write_value(d, &f, &v),
        FieldEdit::Ticked(on) => {
            if on && f.kind == "radio" {
                let_go(d, id)
            }
            flag(d, id, "checked", on)
        }
        FieldEdit::Choose(choice) => {
            let many = has(d, id, "multiple");
            for c in &f.choices {
                if !many {
                    flag(d, c.id, "selected", c.id == choice)
                } else if c.id == choice {
                    flag(d, c.id, "selected", !c.chosen)
                }
            }
        }
        FieldEdit::Remove(c) if mine(c).is_some() => d.remove(c),
        FieldEdit::Rename(c, label) if mine(c).is_some() => rename(d, c, &label),
        FieldEdit::Add(label) if f.tag == "select" => {
            let new = d.create("option");
            say(d, new, &label);
            d.insert(new, id, NONE)
        }
        FieldEdit::Move(c, to) => {
            if let Some(from) = mine(c)
                && let Some(at) = f.choices.get(to).filter(|_| to != from)
                && let Some(group) = d.parent(at.id)
            {
                let before = if to < from { Some(at.id) } else { elements(d, group).skip_while(|i| *i != at.id).nth(1) };
                d.move_to(c, group, before.unwrap_or(NONE));
            }
        }
        _ => {}
    }
}

/// The words a field shows, which can be typed over on the canvas: its value, else its placeholder, or the
/// choice of a drop-down. `None` for one that shows none of its own.
pub fn field_words(d: &Doc, id: Id) -> Option<String> {
    let f = field_of(d, id)?;
    if f.tag == "select" {
        return (!has(d, id, "multiple")).then(|| f.choices.into_iter().find(|c| c.chosen).map_or(String::new(), |c| c.label));
    }
    let shows = f.has().placeholder && f.kind != "password";
    shows.then(|| if f.value.is_empty() { attr(d, id, "placeholder").into() } else { f.value })
}

/// Writes what was typed over the words a field showed, `was`: its value, its placeholder while it has no
/// value, or the name of the choice it shows.
pub fn type_in_field(d: &mut Doc, id: Id, was: &str, now: &str) {
    let Some(f) = field_of(d, id).filter(|_| was != now) else { return };
    if f.tag == "select" {
        if let Some(c) = f.choices.iter().find(|c| c.chosen) {
            rename(d, c.id, &collapsed(now))
        }
    } else if f.value.is_empty() && has(d, id, "placeholder") && attr(d, id, "placeholder") == was {
        d.set_attr(id, Name::of("placeholder"), now)
    } else {
        write_value(d, &f, now)
    }
}
