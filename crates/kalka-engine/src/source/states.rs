//! How an element looks when the page is not at rest or its window is another size: the rules for
//! it under the pointer, in an `@media`, or in its `::before` and `::after`, and changes to them.

use std::ops::Range;

use super::edit::{blank_before, covers, declarations, line_start, same_property, Splice};
use super::media::{container, media, Media, Widths};
use super::rules::Placed;
use super::selector::{list, parts, Match, Selector, Specificity};
use super::{NodeKind, Refusal, Source};
use crate::json::Json;

/// The head of a rule around another that limits where it applies.
#[derive(Clone)]
pub(super) struct Condition {
    text: String,
    pub(super) media: Media,
    /// The container an `@container` asks for by name.
    pub(super) container: Option<String>,
}

impl Condition {
    pub(super) fn is_container(&self) -> bool {
        self.text
            .get(..10)
            .is_some_and(|word| word.eq_ignore_ascii_case("@container"))
    }
}

/// A rule that styles an element.
pub(super) struct Applied {
    /// Its place among `placed_rules`.
    pub(super) place: usize,
    /// Which selector of its list this is, and how many there are.
    part: usize,
    parts: usize,
    pub(super) conditions: Vec<Condition>,
    pub(super) when: Match,
    specificity: Specificity,
}

impl Applied {
    fn at_rest(&self) -> bool {
        self.conditions.is_empty() && self.when.states.is_empty()
    }
}

/// The selectors of a rule, in the rules around it.
pub(super) struct Subject {
    conditions: Vec<Condition>,
    selectors: Vec<Option<Selector>>,
}

/// When a style is to apply that none of an element's rules is for yet.
pub struct NewState<'a> {
    /// What follows `@media`.
    pub media: Option<&'a str>,
    /// A pseudo-class: `hover`.
    pub state: Option<&'a str>,
    /// `before` or `after`.
    pub pseudo: Option<&'a str>,
    /// The element whose state it is, when it is one around the element styled or before it.
    pub of: Option<u32>,
}

/// Whether setting one property can hide what the other sets.
pub(super) fn related(a: &str, b: &str) -> bool {
    same_property(a, b) || covers(a, b) || covers(b, a)
}

/// A name as CSS writes it: `md:w-1/2` is `md\:w-1\/2`.
fn escaped(name: &str) -> String {
    let mut out = String::new();
    for (at, character) in name.chars().enumerate() {
        let digit = character.is_ascii_digit();
        if digit && (at == 0 || (at == 1 && name.starts_with('-'))) {
            out.push_str(&format!("\\{:x} ", character as u32));
        } else if character.is_ascii_alphanumeric()
            || matches!(character, '-' | '_')
            || !character.is_ascii()
        {
            out.push(character);
        } else {
            out.push('\\');
            out.push(character);
        }
    }
    out
}

fn is_word(text: &str) -> bool {
    !text.is_empty()
        && text
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte == b'-')
}

impl Source {
    /// What a rule styles; none for one that styles no element, such as a step of `@keyframes`.
    fn subject(&self, rule: &Placed) -> Option<Subject> {
        let mut conditions = Vec::new();
        let mut parent: Option<Vec<Selector>> = None;
        let own = [&rule.prelude];
        for (at, head) in rule.around.iter().chain(own).enumerate() {
            let head = &self.text[head.clone()];
            let Some(at_rule) = head.strip_prefix('@') else {
                // The rule's own selectors are read below, each with its part of the list.
                if at < rule.around.len() {
                    parent = Some(
                        list(head, parent.as_deref())
                            .into_iter()
                            .flatten()
                            .collect(),
                    );
                }
                continue;
            };
            let end = at_rule
                .find(|character: char| !character.is_ascii_alphanumeric() && character != '-')
                .unwrap_or(at_rule.len());
            let asked = &at_rule[end..];
            let (container, media) = match at_rule[..end].to_ascii_lowercase().as_str() {
                "media" => (None, media(asked)),
                "container" => container(asked),
                "supports" | "layer" => (None, Media::Always),
                _ => return None,
            };
            if media != Media::Always {
                conditions.push(Condition {
                    text: head.to_string(),
                    media,
                    container,
                });
            }
        }
        let head = &self.text[rule.prelude.clone()];
        let selectors = if head.starts_with('@') {
            // Declarations straight in an `@media` are those of the rule around it.
            parent?.into_iter().map(Some).collect()
        } else {
            list(head, parent.as_deref())
        };
        Some(Subject {
            conditions,
            selectors,
        })
    }

    /// The rules that style an element, the last one winning over those before it.
    pub(super) fn applied(&self, rules: &[Placed], index: usize) -> Vec<Applied> {
        self.applied_by(rules, &self.subjects(rules), index)
    }

    /// What each rule styles, to ask of many elements.
    pub(super) fn subjects(&self, rules: &[Placed]) -> Vec<Option<Subject>> {
        rules.iter().map(|rule| self.subject(rule)).collect()
    }

    /// [`Self::applied`], with the `subjects` of the rules read already.
    pub(super) fn applied_by(
        &self,
        rules: &[Placed],
        subjects: &[Option<Subject>],
        index: usize,
    ) -> Vec<Applied> {
        let mut applied: Vec<Applied> = Vec::new();
        for (place, (rule, subject)) in rules.iter().zip(subjects).enumerate() {
            let Some(subject) = subject else {
                continue;
            };
            let parts = if self.text[rule.prelude.clone()].starts_with('@') {
                1
            } else {
                subject.selectors.len()
            };
            let first = applied.len();
            for (part, selector) in subject.selectors.iter().enumerate() {
                let Some(selector) = selector else { continue };
                let Some(when) = self.matches(selector, index) else {
                    continue;
                };
                let same = applied[first..].iter_mut().find(|other| other.when == when);
                if let Some(same) = same {
                    same.specificity = same.specificity.max(selector.specificity);
                    continue;
                }
                applied.push(Applied {
                    place,
                    part: part.min(parts - 1),
                    parts,
                    conditions: subject.conditions.clone(),
                    when,
                    specificity: selector.specificity,
                });
            }
        }
        applied.sort_by_key(|rule| (rule.specificity, rule.place));
        applied
    }

    /// The selectors of a rule that are not understood, so what they style is not known; none for
    /// a rule that styles no element.
    pub(super) fn unread(&self, rule: &Placed) -> Option<Vec<&str>> {
        let subject = self.subject(rule)?;
        let head = &self.text[rule.prelude.clone()];
        if head.starts_with('@') {
            return Some(Vec::new());
        }
        let selectors = parts(head).into_iter().zip(subject.selectors);
        let unread = selectors.filter(|(_, selector)| selector.is_none());
        Some(unread.map(|(part, _)| head[part].trim()).collect())
    }

    /// How many elements a rule styles.
    fn reach(&self, rule: &Placed) -> usize {
        let Some(subject) = self.subject(rule) else {
            return 0;
        };
        (0..self.nodes.len())
            .filter(|&index| {
                subject
                    .selectors
                    .iter()
                    .flatten()
                    .any(|selector| self.matches(selector, index).is_some())
            })
            .count()
    }

    /// The rules for an element that say how it looks other than at rest, or draw beside its
    /// content, as JSON: `[{ rule, part, parts, media: [{ text, min, max }],
    /// states: [{ name, element }], pseudo, reach, declarations }]`, the last one winning. With
    /// `rest`, those for how it looks at rest are among them.
    pub fn states(&self, id: u32, rest: bool) -> Option<String> {
        let index = self.index_of(id)?;
        let rules = self.placed_rules();
        let mut json = Json::new();
        json.begin_array();
        for applied in self.applied(&rules, index) {
            if !rest && applied.at_rest() && applied.when.pseudo.is_none() {
                continue;
            }
            let rule = &rules[applied.place];
            json.begin_object();
            json.key("rule").number(applied.place as f64);
            json.key("part").number(applied.part as f64);
            json.key("parts").number(applied.parts as f64);
            json.key("media").begin_array();
            for condition in &applied.conditions {
                let widths = match condition.media {
                    Media::Widths(widths) => widths,
                    _ => Widths::default(),
                };
                json.begin_object();
                json.key("text").string(&condition.text);
                json.key("min").number_or_null(widths.min);
                json.key("max").number_or_null(widths.max);
                json.end_object();
            }
            json.end_array();
            json.key("states").begin_array();
            for state in &applied.when.states {
                json.begin_object();
                json.key("name").string(&state.name);
                json.key("element").number(f64::from(state.element));
                json.end_object();
            }
            json.end_array();
            json.key("pseudo");
            match &applied.when.pseudo {
                Some(pseudo) => json.string(pseudo),
                None => json.null(),
            };
            json.key("reach").number(self.reach(rule) as f64);
            rule.write_declarations(&self.text, &mut json);
            json.end_object();
        }
        json.end_array();
        Some(json.finish())
    }

    /// Sets a property in a rule for an element, or takes it away for none, and has it win over
    /// what the element is at rest.
    pub fn say(
        &mut self,
        id: u32,
        place: usize,
        property: &str,
        value: Option<&str>,
    ) -> Result<(), Refusal> {
        let mut next = self.clone();
        next.set_rule(place as u32, property, value)?;
        if value.is_some() {
            next.have_win(id, place, property)?;
        }
        *self = next;
        Ok(())
    }

    /// Marks a declaration `!important` when another that always applies would hide it.
    fn have_win(&mut self, id: u32, place: usize, property: &str) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let rules = self.placed_rules();
        let applied = self.applied(&rules, index);
        let Some(mine) = applied.iter().rev().find(|rule| rule.place == place) else {
            return Ok(());
        };
        let inline = mine.when.pseudo.is_none()
            && self.attribute(id, "style").is_some_and(|style| {
                declarations(&style)
                    .iter()
                    .any(|said| related(&style[said.name.clone()], property))
            });
        let hidden = inline
            || applied
                .iter()
                .filter(|rule| rule.at_rest() && rule.when.pseudo == mine.when.pseudo)
                .filter(|rule| rule.place != place)
                .any(|rule| {
                    let later = (rule.specificity, rule.place) > (mine.specificity, mine.place);
                    rules[rule.place]
                        .declarations
                        .iter()
                        .any(|(name, _, important)| {
                            (later || *important) && related(&self.text[name.clone()], property)
                        })
                });
        if hidden {
            self.mark_important(place, property)?;
        }
        Ok(())
    }

    /// Adds `!important` to what a rule says of a property, unless it has it.
    pub(super) fn mark_important(&mut self, place: usize, property: &str) -> Result<(), Refusal> {
        let rules = self.placed_rules();
        let said = rules[place]
            .declarations
            .iter()
            .rposition(|(name, _, _)| same_property(&self.text[name.clone()], property));
        let Some(said) = said else { return Ok(()) };
        let (_, value, important) = &rules[place].declarations[said];
        if *important {
            return Ok(());
        }
        let splice = Splice::insert(value.end, " !important".into());
        self.change(splice, &[], |next| {
            next.placed_rules()
                .get(place)
                .and_then(|rule| rule.declarations.get(said))
                .is_some_and(|(_, _, important)| *important)
        })
    }

    /// Gives an element a rule for a state, a window or a pseudo-element it has none for, which
    /// sets one property and styles no other element.
    pub fn add_state(
        &mut self,
        id: u32,
        new: &NewState,
        property: &str,
        value: &str,
    ) -> Result<(), Refusal> {
        if [new.state, new.pseudo]
            .into_iter()
            .flatten()
            .any(|word| !is_word(word))
        {
            return Err(Refusal::Misread);
        }
        let mut next = self.clone();
        let mut selector = next.own_selector(id)?;
        let state = new
            .state
            .map(|state| format!(":{state}"))
            .unwrap_or_default();
        match new.of.filter(|&of| of != id) {
            Some(of) => {
                let joined = next.combinator_from(of, id).ok_or(Refusal::Misread)?;
                selector = format!("{}{state}{joined}{selector}", next.own_selector(of)?);
            }
            None => selector.push_str(&state),
        }
        let mut says = vec![format!("{property}: {value}")];
        if let Some(pseudo) = new.pseudo {
            selector.push_str(&format!("::{pseudo}"));
            // Without content there is no such element to style.
            if property != "content" {
                says.insert(0, "content: \"\"".into());
            }
        }
        let place = next.write_rule(new.media, &selector, &says)?;
        next.have_win(id, place, property)?;
        *self = next;
        Ok(())
    }

    /// What a selector writes between an element and one in it, or one after it.
    fn combinator_from(&self, from: u32, to: u32) -> Option<&'static str> {
        let (from, to) = (self.index_of(from)?, self.index_of(to)?);
        let around = |index| self.parent_element(index);
        if std::iter::successors(around(to), |&at| around(at)).any(|at| at == from) {
            return Some(" ");
        }
        (around(from) == around(to) && from < to).then_some(" ~ ")
    }

    /// A selector for one element: its id, a class only it has, or one it is given.
    fn own_selector(&mut self, id: u32) -> Result<String, Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let NodeKind::Element { name, .. } = &self.nodes[index].kind else {
            return Err(Refusal::NotFound);
        };
        let tag = name.clone();
        let count = |attribute: &str, wanted: &str| {
            self.nodes
                .iter()
                .filter_map(|node| self.attribute(node.id, attribute))
                .filter(|value| value.split_ascii_whitespace().any(|name| name == wanted))
                .count()
        };
        if let Some(own) = self.attribute(id, "id") {
            if !own.is_empty() && !own.contains(char::is_whitespace) && count("id", &own) == 1 {
                return Ok(format!("#{}", escaped(&own)));
            }
        }
        let classes = self.attribute(id, "class").unwrap_or_default();
        if let Some(own) = classes
            .split_ascii_whitespace()
            .find(|name| count("class", name) == 1)
        {
            return Ok(format!(".{}", escaped(own)));
        }
        let base = classes
            .split_ascii_whitespace()
            .find(|name| is_word(name))
            .unwrap_or(&tag);
        let own = (2..)
            .map(|number| format!("{base}-{number}"))
            .find(|name| !self.text.contains(name.as_str()))
            .ok_or(Refusal::Misread)?;
        let with = if classes.trim().is_empty() {
            own.clone()
        } else {
            format!("{} {own}", classes.trim_end())
        };
        self.set_attribute(id, "class", Some(&with))?;
        Ok(format!(".{}", escaped(&own)))
    }

    /// Writes a rule after all others, or last in the `@media` when there is one; its place.
    fn write_rule(
        &mut self,
        media: Option<&str>,
        selector: &str,
        says: &[String],
    ) -> Result<usize, Refusal> {
        let rules = self.placed_rules();
        let rule = format!("{selector} {{ {}; }}", says.join("; "));
        let mut wanted: Vec<String> = Vec::new();
        let mut added = vec![selector.to_string()];
        added.extend(says.iter().cloned());

        let spaceless = |text: &str| text.split_whitespace().collect::<String>();
        let head = media.map(|media| format!("@media {media}"));
        let around = head.as_ref().and_then(|head| {
            rules.iter().rposition(|rule| {
                rule.around.is_empty()
                    && spaceless(&self.text[rule.prelude.clone()]) == spaceless(head)
            })
        });
        let mut before = rules.len();
        let splice = if let Some(around) = around {
            let block = &rules[around].block;
            wanted.push(self.text[rules[around].prelude.clone()].to_string());
            let inside = around
                + 1
                + rules[around + 1..]
                    .iter()
                    .take_while(|rule| rule.range.start < block.end)
                    .count();
            before = inside;
            let last = rules[around + 1..inside]
                .iter()
                .rfind(|rule| rule.around.len() == 1);
            match last {
                Some(last) => {
                    let line = line_start(&self.text, last.range.start);
                    let line = if line.is_empty() { " " } else { line };
                    Splice::insert(last.range.end, format!("{line}{rule}"))
                }
                None => Splice::insert(block.start, format!(" {rule} ")),
            }
        } else {
            let whole = |line: &str| match &head {
                Some(head) => format!("{head} {{{line}  {rule}{line}}}"),
                None => rule.clone(),
            };
            wanted.extend(head.clone());
            match rules.iter().rfind(|rule| rule.around.is_empty()) {
                Some(last) => {
                    let line = line_start(&self.text, last.range.start);
                    let line = if line.is_empty() { "\n" } else { line };
                    Splice::insert(last.range.end, format!("{line}{}", whole(line)))
                }
                None => self.first_sheet(&whole("\n")),
            }
        };
        let alone = around.is_none() && head.is_some();
        wanted.extend(added);
        let said = |source: &Source| -> Vec<Vec<String>> {
            source
                .placed_rules()
                .iter()
                .map(|rule| rule.says(&source.text))
                .collect()
        };
        let mut all = said(self);
        if alone {
            all.insert(before, vec![wanted[0].clone()]);
            before += 1;
        }
        all.insert(before, wanted);
        self.change(splice, &[], |next| said(next) == all)?;
        Ok(before)
    }

    /// Where to write rules in a page that has none: its `<style>`, or one of its own.
    fn first_sheet(&self, rules: &str) -> Splice {
        if let Some(sheet) = self.sheets().last() {
            return Splice::insert(sheet.end, format!("\n{rules}\n"));
        }
        let style = format!("<style>\n{rules}\n</style>\n");
        let place = |wanted: &str| {
            self.nodes.iter().find_map(|node| match &node.kind {
                NodeKind::Element {
                    name, open, close, ..
                } if name == wanted => Some((open.clone()?, close.clone())),
                _ => None,
            })
        };
        let at = match (place("head"), place("body"), place("html")) {
            (Some((open, close)), _, _) => close.map_or(open.end, |close| close.start),
            (_, Some((open, _)), _) => open.start,
            (_, _, Some((open, _))) => open.end,
            _ => self
                .nodes
                .iter()
                .filter(|node| matches!(node.kind, NodeKind::Element { .. } | NodeKind::Text(_)))
                .filter_map(|node| node.range.as_ref())
                .map(|range| range.start)
                .min()
                .unwrap_or(self.text.len()),
        };
        Splice::insert(at, style)
    }

    /// Takes away what a rule says itself, or one selector of its list when it has others. The
    /// rule goes, and an `@media` it leaves empty, unless there are rules in it.
    pub fn remove_rule(&mut self, place: usize, part: usize) -> Result<(), Refusal> {
        let rules = self.placed_rules();
        let rule = rules.get(place).ok_or(Refusal::NotFound)?;
        let prelude = &self.text[rule.prelude.clone()];
        let selectors = parts(prelude);
        if !prelude.starts_with('@') && selectors.len() > 1 {
            let selector = selectors.get(part).ok_or(Refusal::NotFound)?;
            let start = rule.prelude.start;
            let range = if part == 0 {
                let next = &prelude[selectors[1].clone()];
                let blank = next.len() - next.trim_start().len();
                selector.start..selectors[1].start + blank
            } else {
                selector.start - 1..selector.end
            };
            let count = rules.len();
            let splice = Splice {
                range: start + range.start..start + range.end,
                with: String::new(),
            };
            return self.change(splice, &[], |next| {
                let now = next.placed_rules();
                now.len() == count
                    && parts(&next.text[now[place].prelude.clone()]).len() == selectors.len() - 1
            });
        }
        let holds = |outer: &Range<usize>, range: &Range<usize>| {
            outer.start <= range.start && range.end <= outer.end
        };
        if rules
            .iter()
            .enumerate()
            .any(|(at, other)| at != place && holds(&rule.block, &other.range))
        {
            let names: Vec<String> = rule
                .declarations
                .iter()
                .map(|(name, _, _)| self.text[name.clone()].to_string())
                .collect();
            let mut next = self.clone();
            for name in names {
                next.set_rule(place as u32, &name, None)?;
            }
            *self = next;
            return Ok(());
        }
        let mut gone = place;
        while let Some(outer) = rules[..gone]
            .iter()
            .rposition(|outer| holds(&outer.block, &rules[gone].range))
        {
            let others = rules
                .iter()
                .filter(|other| holds(&rules[outer].block, &other.range))
                .filter(|other| !holds(&rules[gone].range, &other.range))
                .count();
            if others > 0
                || !rules[outer].declarations.is_empty()
                || !self.text[rules[outer].prelude.clone()].starts_with('@')
            {
                break;
            }
            gone = outer;
        }
        let range = rules[gone].range.clone();
        let left = rules
            .iter()
            .filter(|rule| !holds(&range, &rule.range))
            .count();
        let start = range.start - blank_before(&self.text, range.start).len();
        let splice = Splice {
            range: start..range.end,
            with: String::new(),
        };
        self.change(splice, &[], |next| next.placed_rules().len() == left)
    }
}
