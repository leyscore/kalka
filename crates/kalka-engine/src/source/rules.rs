//! The rules of a page's `<style>` elements, one by one: the ones that say how an element looks
//! under the pointer, in a narrow window or in its `::before`, which no `style` attribute can.

use std::ops::Range;

use super::css::{self, Item, Rule};
use super::edit::{line_start, Splice};
use super::media::{media, Media};
use super::{Refusal, Source};
use crate::json::Json;

/// A rule as it lies in the page, its ranges in the whole text.
pub(super) struct Placed {
    pub prelude: Range<usize>,
    /// The heads of the rules around it, such as `@media (width < 600px)`, outermost first.
    pub around: Vec<Range<usize>>,
    pub block: Range<usize>,
    pub range: Range<usize>,
    /// Name, value and whether it is `!important`, for each declaration of its own.
    pub declarations: Vec<(Range<usize>, Range<usize>, bool)>,
}

impl Placed {
    /// Where the rule is, its selector and what it sets, as written in `text`.
    pub fn says(&self, text: &str) -> Vec<String> {
        let heads = self.around.iter().chain([&self.prelude]);
        let sets = self.declarations.iter().map(|(name, value, important)| {
            let mark = if *important { " !important" } else { "" };
            format!("{}: {}{mark}", &text[name.clone()], &text[value.clone()])
        });
        heads
            .map(|head| text[head.clone()].to_string())
            .chain(sets)
            .collect()
    }
}

impl Placed {
    /// What it sets, as the `declarations` of the object being written.
    pub fn write_declarations(&self, text: &str, json: &mut Json) {
        json.key("declarations").begin_array();
        for (name, value, important) in &self.declarations {
            json.begin_object();
            json.key("name").string(&text[name.clone()]);
            json.key("value").string(&text[value.clone()]);
            json.key("important").bool(*important);
            json.end_object();
        }
        json.end_array();
    }
}

fn moved(range: &Range<usize>, by: usize) -> Range<usize> {
    range.start + by..range.end + by
}

fn place(rules: &mut Vec<Placed>, rule: &Rule, around: &[Range<usize>], sheet: usize) {
    // `@import …;` has no block to say anything in.
    let Some(block) = &rule.block else { return };
    let prelude = moved(&rule.prelude, sheet);
    rules.push(Placed {
        prelude: prelude.clone(),
        around: around.to_vec(),
        block: moved(block, sheet),
        range: moved(&rule.range, sheet),
        declarations: rule
            .items
            .iter()
            .filter_map(|item| match item {
                Item::Declaration(said) => Some((
                    moved(&said.name, sheet),
                    moved(&said.value, sheet),
                    said.important,
                )),
                Item::Rule(_) => None,
            })
            .collect(),
    });
    let mut inside = around.to_vec();
    inside.push(prelude);
    for item in &rule.items {
        if let Item::Rule(nested) = item {
            place(rules, nested, &inside, sheet);
        }
    }
}

impl Source {
    /// Every rule with a block, in the order they are written, nested ones after the one they
    /// are in. An edit names a rule by its place here.
    pub(super) fn placed_rules(&self) -> Vec<Placed> {
        let mut rules = Vec::new();
        for sheet in self.sheets() {
            for item in css::sheet(&self.text[sheet.clone()]) {
                if let Item::Rule(rule) = item {
                    place(&mut rules, &rule, &[], sheet.start);
                }
            }
        }
        rules
    }

    fn media_of(&self, prelude: &Range<usize>) -> Media {
        let head = &self.text[prelude.clone()];
        match head.get(..6) {
            Some(word) if word.eq_ignore_ascii_case("@media") => media(&head[6..]),
            _ => Media::Other,
        }
    }

    /// The rules as JSON: `[{ selector, around, declarations: [{ name, value, important }] }]`,
    /// an `@media` about the width of the window with the widths it applies at, `min` and `max`,
    /// and one that styles elements with the selectors not understood, if any, as `unread`.
    pub fn rules(&self) -> String {
        let text = |range: &Range<usize>| &self.text[range.clone()];
        let mut json = Json::new();
        json.begin_array();
        for rule in self.placed_rules() {
            json.begin_object();
            json.key("selector").string(text(&rule.prelude));
            json.key("around").begin_array();
            for head in &rule.around {
                json.string(text(head));
            }
            json.end_array();
            rule.write_declarations(&self.text, &mut json);
            if let Some(unread) = self.unread(&rule) {
                json.key("unread").begin_array();
                for selector in unread {
                    json.string(selector);
                }
                json.end_array();
            }
            if let Media::Widths(widths) = self.media_of(&rule.prelude) {
                json.key("min").number_or_null(widths.min);
                json.key("max").number_or_null(widths.max);
            }
            json.end_object();
        }
        json.end_array();
        json.finish()
    }

    /// Sets a property in the rule at `place` among `rules`, or takes it away for none.
    pub fn set_rule(
        &mut self,
        place: u32,
        property: &str,
        value: Option<&str>,
    ) -> Result<(), Refusal> {
        let rules = self.placed_rules();
        let rule = rules.get(place as usize).ok_or(Refusal::NotFound)?;
        self.set_in_rule(rule.block.clone(), property, value)
    }

    /// Writes a rule that sets one property right after the one at `place`, beside it.
    pub fn add_rule(
        &mut self,
        place: u32,
        selector: &str,
        property: &str,
        value: &str,
    ) -> Result<(), Refusal> {
        let rules = self.placed_rules();
        let rule = rules.get(place as usize).ok_or(Refusal::NotFound)?;
        let at = rule.range.end;
        let line = line_start(&self.text, rule.range.start);
        // The first rule of a sheet can stand on the line of its `<style>`.
        let line = if line.is_empty() { " " } else { line };
        let with = format!("{line}{selector} {{ {property}: {value}; }}");
        let splice = Splice {
            range: at..at,
            with,
        };
        let says = |source: &Source| -> Vec<Vec<String>> {
            source
                .placed_rules()
                .iter()
                .map(|rule| rule.says(&source.text))
                .collect()
        };
        let nested = rules[place as usize + 1..]
            .iter()
            .take_while(|other| other.range.start < at)
            .count();
        let mut wanted = says(self);
        let mut added: Vec<String> = rule
            .around
            .iter()
            .map(|head| self.text[head.clone()].to_string())
            .collect();
        added.extend([selector.to_string(), format!("{property}: {value}")]);
        wanted.insert(place as usize + nested + 1, added);
        self.change(splice, &[], |next| says(next) == wanted)
    }
}
