// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The JSON of a tool's input, read while a model writes it.
use serde_json::{Map, Value};

/// An object, as far as it has come. Each letter is read once, however long it gets.
#[derive(Default)]
pub struct Partial {
    /// All that came.
    raw: String,
    at: At,
    key: String,
    /// The text of the value being written: without its quotes and escapes when it is a text.
    value: String,
    code: Code,
    done: Map<String, Value>,
}
#[derive(Default, Clone, Copy, PartialEq)]
enum At {
    #[default]
    Start,
    BeforeKey,
    Key,
    Colon,
    BeforeValue,
    Text,
    /// Something else than a text: how deep, and whether inside a text there.
    Other { deep: u32, text: bool, skip: bool },
    AfterValue,
    End,
    /// Not JSON.
    Lost,
}
/// Within an escape.
#[derive(Default)]
struct Code {
    on: bool,
    /// Letters of `\uXXXX` still to come, and their number so far.
    left: u8,
    n: u32,
    /// The first half of a pair.
    high: u32,
}

impl Partial {
    pub fn push(&mut self, more: &str) {
        self.raw.push_str(more);
        for c in more.chars() {
            self.letter(c)
        }
    }
    pub fn raw(&self) -> &str {
        &self.raw
    }
    /// The values that are whole, and the text `growing` as far as it goes.
    pub fn so_far(&self, growing: &str) -> Map<String, Value> {
        let mut m = self.done.clone();
        if self.at == At::Text && self.key == growing {
            m.insert(growing.into(), self.value.clone().into());
        }
        m
    }
    /// The text `key` has begun.
    pub fn has(&self, key: &str) -> bool {
        self.done.contains_key(key) || self.at == At::Text && self.key == key
    }
    /// What was written, once it is whole. No input at all is an empty one.
    pub fn whole(&self) -> Option<Value> {
        if self.raw.trim().is_empty() {
            return Some(Value::Object(Map::new()));
        }
        serde_json::from_str(&self.raw).ok().filter(Value::is_object)
    }

    fn letter(&mut self, c: char) {
        let space = c.is_ascii_whitespace();
        match self.at {
            At::Start if c == '{' => self.at = At::BeforeKey,
            At::BeforeKey if c == '"' => {
                self.key.clear();
                self.at = At::Key
            }
            At::BeforeKey | At::AfterValue if c == '}' => self.at = At::End,
            At::Key => {
                if self.code.read(c, &mut self.key) {
                    self.at = At::Colon
                }
            }
            At::Colon if c == ':' => self.at = At::BeforeValue,
            At::BeforeValue if !space => {
                self.value.clear();
                if c == '"' {
                    self.at = At::Text
                } else {
                    self.at = At::Other { deep: 0, text: false, skip: false };
                    self.letter(c)
                }
            }
            At::Text => {
                if self.code.read(c, &mut self.value) {
                    self.done.insert(self.key.clone(), std::mem::take(&mut self.value).into());
                    self.at = At::AfterValue
                }
            }
            At::Other { deep, text, skip } => {
                if deep == 0 && !text && matches!(c, ',' | '}') {
                    if let Ok(v) = serde_json::from_str(&self.value) {
                        self.done.insert(self.key.clone(), v);
                    }
                    self.at = if c == ',' { At::BeforeKey } else { At::End };
                    return;
                }
                self.value.push(c);
                self.at = match c {
                    _ if skip => At::Other { deep, text, skip: false },
                    '\\' if text => At::Other { deep, text, skip: true },
                    '"' => At::Other { deep, text: !text, skip },
                    '{' | '[' if !text => At::Other { deep: deep + 1, text, skip },
                    '}' | ']' if !text => At::Other { deep: deep.saturating_sub(1), text, skip },
                    _ => self.at,
                }
            }
            At::AfterValue if c == ',' => self.at = At::BeforeKey,
            At::End | At::Lost => {}
            _ if space => {}
            _ => self.at = At::Lost,
        }
    }
}
impl Code {
    /// Reads a letter of a text; `true` at the quote that ends it.
    fn read(&mut self, c: char, to: &mut String) -> bool {
        if self.left > 0 {
            self.n = self.n << 4 | c.to_digit(16).unwrap_or(0);
            self.left -= 1;
            if self.left == 0 {
                match self.n {
                    0xD800..0xDC00 => self.high = self.n,
                    0xDC00..0xE000 if self.high > 0 => {
                        to.extend(char::from_u32(0x10000 + ((self.high - 0xD800) << 10) + (self.n - 0xDC00)));
                        self.high = 0
                    }
                    n => to.push(char::from_u32(n).unwrap_or('\u{FFFD}')),
                }
            }
            return false;
        }
        if self.on {
            self.on = false;
            match c {
                'n' => to.push('\n'),
                't' => to.push('\t'),
                'r' => to.push('\r'),
                'b' => to.push('\u{8}'),
                'f' => to.push('\u{c}'),
                'u' => (self.left, self.n) = (4, 0),
                c => to.push(c),
            }
            return false;
        }
        match c {
            '"' => return true,
            '\\' => self.on = true,
            c => to.push(c),
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn cut_anywhere_it_gives_what_there_is() {
        let whole = json!({ "name": "É \"home\"\n", "x": -12.5, "deep": { "a": ["}", 1, "\\\""] }, "yes": true, "html": "<p class=\"a\">é 😀 \\ </p>\t", "done": false });
        for text in [whole.to_string(), serde_json::to_string_pretty(&whole).unwrap(), whole.to_string().replace('😀', "\\ud83d\\ude00").replace("<", "\\u003c")] {
            let html = whole["html"].as_str().unwrap();
            let mut p = Partial::default();
            let mut long = 0;
            for c in text.chars() {
                p.push(&c.to_string());
                let m = p.so_far("html");
                for (k, v) in &m {
                    if k == "html" {
                        let v = v.as_str().unwrap();
                        assert!(html.starts_with(v) && v.len() >= long);
                        long = v.len()
                    } else {
                        assert_eq!(v, &whole[k])
                    }
                }
            }
            assert_eq!(Value::Object(p.so_far("html")), whole);
            assert_eq!(p.whole().unwrap(), whole);
        }
    }

    #[test]
    fn what_is_no_object_is_nothing() {
        for bad in ["[1]", "{\"a\" 1}", "null", "{\"a\":", "{\"a\":\"b"] {
            let mut p = Partial::default();
            p.push(bad);
            assert!(p.whole().is_none(), "{bad}");
            assert!(p.so_far("html").is_empty(), "{bad}")
        }
        assert_eq!(Partial::default().whole(), Some(json!({})));
    }
}
