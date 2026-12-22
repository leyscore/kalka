//! Selectors tried on the elements of a written page. What a design at rest is not, such as under
//! the pointer, is not a miss: the match says which states it takes.

use super::css::pass_over;
use super::{NodeKind, Source};

/// How specific a selector is: ids, then classes, then element names.
pub type Specificity = [u32; 3];

/// A state an element has to be in, by its pseudo-class: `hover`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct State {
    pub name: String,
    /// The element that has to be in it: the one styled, or one around it.
    pub element: u32,
}

/// What a selector needs besides the element it matches.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Match {
    pub states: Vec<State>,
    /// `before` or `after` when it styles that and not the element itself.
    pub pseudo: Option<String>,
}

/// Pseudo-classes for what a person does to an element, which no design at rest shows.
const STATES: [&str; 5] = ["hover", "focus", "focus-visible", "focus-within", "active"];
/// Pseudo-classes for what an attribute says, or a person does.
const TOGGLED: [&str; 2] = ["checked", "disabled"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Combinator {
    Descendant,
    Child,
    Next,
    Later,
}

#[derive(Debug, Clone)]
enum Test {
    Tag(String),
    Id(String),
    Class(String),
    Attribute {
        name: String,
        operator: Option<char>,
        value: String,
        any_case: bool,
    },
    State(String),
    Toggled(String),
    Is(Vec<Selector>),
    Not(Vec<Selector>),
    Nth {
        step: i32,
        offset: i32,
        from_end: bool,
        of_type: bool,
    },
    Only {
        of_type: bool,
    },
    Empty,
    Root,
    Link,
}

/// A selector without commas, read from the element it styles outwards.
#[derive(Debug, Clone)]
pub struct Selector {
    /// The tests on each element, and how it relates to the one before it here.
    compounds: Vec<(Combinator, Vec<Test>)>,
    pseudo: Option<String>,
    pub specificity: Specificity,
}

fn add(to: &mut Specificity, more: Specificity) {
    for (sum, part) in to.iter_mut().zip(more) {
        *sum += part;
    }
}

fn most(selectors: &[Selector]) -> Specificity {
    selectors
        .iter()
        .map(|selector| selector.specificity)
        .max()
        .unwrap_or_default()
}

/// Splits a list at its commas, those in brackets and strings left alone.
pub fn parts(list: &str) -> Vec<std::ops::Range<usize>> {
    let bytes = list.as_bytes();
    let mut parts = Vec::new();
    let (mut depth, mut start, mut at) = (0usize, 0, 0);
    while at < bytes.len() {
        let after = pass_over(list, at, bytes.len());
        if after > at {
            at = after;
            continue;
        }
        match bytes[at] {
            b'(' | b'[' => depth += 1,
            b')' | b']' => depth = depth.saturating_sub(1),
            b',' if depth == 0 => {
                parts.push(start..at);
                start = at + 1;
            }
            _ => {}
        }
        at += 1;
    }
    parts.push(start..bytes.len());
    parts
}

/// Reads a list of selectors. Each this reader does not know is none, for it matches nothing.
/// `parent` is what `&` stands for in a rule inside another.
pub fn list(text: &str, parent: Option<&[Selector]>) -> Vec<Option<Selector>> {
    parts(text)
        .into_iter()
        .map(|part| {
            Reader {
                text: &text[part],
                at: 0,
                parent,
            }
            .selector()
        })
        .collect()
}

struct Reader<'a> {
    text: &'a str,
    at: usize,
    parent: Option<&'a [Selector]>,
}

fn names(character: char) -> bool {
    character.is_ascii_alphanumeric() || matches!(character, '-' | '_') || !character.is_ascii()
}

impl Reader<'_> {
    fn peek(&self) -> Option<char> {
        self.text[self.at..].chars().next()
    }

    fn take(&mut self) -> Option<char> {
        let character = self.peek()?;
        self.at += character.len_utf8();
        Some(character)
    }

    fn takes(&mut self, wanted: char) -> bool {
        let found = self.peek() == Some(wanted);
        if found {
            self.take();
        }
        found
    }

    /// Past the spaces and the comments; whether there were any.
    fn space(&mut self) -> bool {
        let start = self.at;
        loop {
            while self.peek().is_some_and(char::is_whitespace) {
                self.take();
            }
            if !self.text[self.at..].starts_with("/*") {
                return self.at > start;
            }
            self.at = pass_over(self.text, self.at, self.text.len());
        }
    }

    /// A name, its escapes resolved: `md\:w-1\/2` is a class of `md:w-1/2`.
    fn name(&mut self) -> Option<String> {
        let mut name = String::new();
        while let Some(character) = self.peek() {
            if character == '\\' {
                self.take();
                name.push(self.escaped()?);
            } else if names(character) {
                name.push(character);
                self.take();
            } else {
                break;
            }
        }
        (!name.is_empty()).then_some(name)
    }

    fn escaped(&mut self) -> Option<char> {
        let digits: String = self.text[self.at..]
            .chars()
            .take(6)
            .take_while(char::is_ascii_hexdigit)
            .collect();
        if digits.is_empty() {
            return self.take();
        }
        self.at += digits.len();
        if self.peek().is_some_and(char::is_whitespace) {
            self.take();
        }
        char::from_u32(u32::from_str_radix(&digits, 16).ok()?)
    }

    /// The text up to the bracket that closes the one just taken.
    fn inside(&mut self, close: char) -> Option<String> {
        let start = self.at;
        let mut depth = 0;
        while let Some(character) = self.peek() {
            let after = pass_over(self.text, self.at, self.text.len());
            if after > self.at {
                self.at = after;
                continue;
            }
            if depth == 0 && character == close {
                let inside = self.text[start..self.at].to_string();
                self.take();
                return Some(inside);
            }
            match character {
                '(' | '[' => depth += 1,
                ')' | ']' => depth -= 1,
                _ => {}
            }
            self.take();
        }
        None
    }

    fn combinator(&mut self) -> Option<Combinator> {
        let spaced = self.space();
        let combinator = match self.peek() {
            Some('>') => Combinator::Child,
            Some('+') => Combinator::Next,
            Some('~') => Combinator::Later,
            Some(_) if spaced => return Some(Combinator::Descendant),
            _ => return None,
        };
        self.take();
        self.space();
        Some(combinator)
    }

    fn selector(mut self) -> Option<Selector> {
        let mut specificity = Specificity::default();
        let mut compounds: Vec<(Combinator, Vec<Test>)> = Vec::new();
        let mut pseudo = None;
        self.space();
        // A rule in another says where its element is from the other's, unless it names it itself.
        let relative = matches!(self.peek(), Some('>' | '+' | '~'));
        if let Some(parent) = self.parent.filter(|_| relative || !self.text.contains('&')) {
            add(&mut specificity, most(parent));
            compounds.push((Combinator::Descendant, vec![Test::Is(parent.to_vec())]));
        } else if relative {
            return None;
        }
        let mut relation = if relative {
            self.combinator()?
        } else {
            Combinator::Descendant
        };
        loop {
            if pseudo.is_some() {
                return None;
            }
            let start = self.at;
            let mut tests = Vec::new();
            while let Some(character) = self.peek() {
                match character {
                    '*' => {
                        self.take();
                    }
                    '#' => {
                        self.take();
                        tests.push(Test::Id(self.name()?));
                        specificity[0] += 1;
                    }
                    '.' => {
                        self.take();
                        tests.push(Test::Class(self.name()?));
                        specificity[1] += 1;
                    }
                    '[' => {
                        self.take();
                        tests.push(self.attribute()?);
                        specificity[1] += 1;
                    }
                    '&' => {
                        self.take();
                        let parent = self.parent?;
                        tests.push(Test::Is(parent.to_vec()));
                        add(&mut specificity, most(parent));
                    }
                    ':' => {
                        self.take();
                        if let Some(name) = self.pseudo_element()? {
                            pseudo = Some(name);
                            specificity[2] += 1;
                            break;
                        }
                        let (test, weight) = self.pseudo_class()?;
                        tests.extend(test);
                        add(&mut specificity, weight);
                    }
                    character if names(character) || character == '\\' => {
                        tests.push(Test::Tag(self.name()?));
                        specificity[2] += 1;
                    }
                    _ => break,
                }
            }
            if self.at == start {
                return None;
            }
            compounds.push((relation, tests));
            match self.combinator() {
                Some(next) if self.at < self.text.len() => relation = next,
                _ => break,
            }
        }
        if self.at < self.text.len() {
            return None;
        }
        compounds.reverse();
        Some(Selector {
            compounds,
            pseudo,
            specificity,
        })
    }

    /// `::before` or `:before`, its first colon taken; an error for another pseudo-element.
    fn pseudo_element(&mut self) -> Option<Option<String>> {
        let start = self.at;
        let double = self.takes(':');
        let name = self.name()?.to_ascii_lowercase();
        if name == "before" || name == "after" {
            return Some(Some(name));
        }
        self.at = start;
        (!double).then_some(None)
    }

    fn pseudo_class(&mut self) -> Option<(Option<Test>, Specificity)> {
        const CLASS: Specificity = [0, 1, 0];
        let name = self.name()?.to_ascii_lowercase();
        let argument = if self.takes('(') {
            Some(self.inside(')')?)
        } else {
            None
        };
        if let Some(argument) = argument {
            let of_type = name.ends_with("-of-type");
            return match name.as_str() {
                "is" | "where" | "not" => {
                    let inside: Vec<Selector> = list(&argument, self.parent_for(&argument))
                        .into_iter()
                        .collect::<Option<_>>()?;
                    let weight = if name == "where" {
                        Specificity::default()
                    } else {
                        most(&inside)
                    };
                    let test = if name == "not" { Test::Not } else { Test::Is };
                    Some((Some(test(inside)), weight))
                }
                "nth-child" | "nth-last-child" | "nth-of-type" | "nth-last-of-type" => {
                    let (step, offset) = nth(&argument)?;
                    let from_end = name.starts_with("nth-last");
                    let test = Test::Nth {
                        step,
                        offset,
                        from_end,
                        of_type,
                    };
                    Some((Some(test), CLASS))
                }
                _ => None,
            };
        }
        let of_type = name.ends_with("-of-type");
        let first = |from_end| Test::Nth {
            step: 0,
            offset: 1,
            from_end,
            of_type,
        };
        let test = match name.as_str() {
            "first-child" | "first-of-type" => first(false),
            "last-child" | "last-of-type" => first(true),
            "only-child" | "only-of-type" => Test::Only { of_type },
            "empty" => Test::Empty,
            "root" => Test::Root,
            "link" | "any-link" => Test::Link,
            name if STATES.contains(&name) => Test::State(name.to_string()),
            name if TOGGLED.contains(&name) => Test::Toggled(name.to_string()),
            _ => return None,
        };
        Some((Some(test), CLASS))
    }

    /// Inside brackets only `&` means the parent: `:is(a)` in a rule is not `:is(& a)`.
    fn parent_for(&self, argument: &str) -> Option<&[Selector]> {
        self.parent.filter(|_| argument.contains('&'))
    }

    fn attribute(&mut self) -> Option<Test> {
        self.space();
        let name = self.name()?;
        self.space();
        if self.takes(']') {
            return Some(Test::Attribute {
                name,
                operator: None,
                value: String::new(),
                any_case: false,
            });
        }
        let operator = self.take()?;
        if operator != '=' && !(matches!(operator, '~' | '|' | '^' | '$' | '*') && self.takes('='))
        {
            return None;
        }
        self.space();
        let value = match self.peek()? {
            '"' | '\'' => {
                let end = pass_over(self.text, self.at, self.text.len());
                let inside = self.text.get(self.at + 1..end - 1)?.to_string();
                self.at = end;
                inside
            }
            _ => self.name()?,
        };
        self.space();
        let any_case = self.takes('i') || self.takes('I');
        self.space();
        self.takes(']').then_some(Test::Attribute {
            name,
            operator: Some(operator),
            value,
            any_case,
        })
    }
}

/// `2n + 1`, `odd` or `3` as a step and an offset.
fn nth(text: &str) -> Option<(i32, i32)> {
    let text: String = text
        .to_ascii_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .concat();
    match text.as_str() {
        "odd" => return Some((2, 1)),
        "even" => return Some((2, 0)),
        _ => {}
    }
    let Some((step, offset)) = text.split_once('n') else {
        return Some((0, text.parse().ok()?));
    };
    let step = match step {
        "" | "+" => 1,
        "-" => -1,
        step => step.parse().ok()?,
    };
    let offset = if offset.is_empty() {
        0
    } else {
        offset.parse().ok()?
    };
    Some((step, offset))
}

impl Source {
    /// Whether a selector styles the element at `index`, and in which states; none when not.
    pub fn matches(&self, selector: &Selector, index: usize) -> Option<Match> {
        let mut states = Vec::new();
        self.meets(selector, index, &mut states).then(|| Match {
            states,
            pseudo: selector.pseudo.clone(),
        })
    }

    fn meets(&self, selector: &Selector, index: usize, states: &mut Vec<State>) -> bool {
        self.meets_from(&selector.compounds, index, states)
    }

    fn meets_from(
        &self,
        compounds: &[(Combinator, Vec<Test>)],
        index: usize,
        states: &mut Vec<State>,
    ) -> bool {
        let Some(((relation, tests), outer)) = compounds.split_first() else {
            return true;
        };
        let known = states.len();
        if !tests.iter().all(|test| self.passes(test, index, states)) {
            states.truncate(known);
            return false;
        }
        if outer.is_empty() {
            return true;
        }
        let mut at = index;
        loop {
            let next = match relation {
                Combinator::Descendant | Combinator::Child => self.parent_element(at),
                Combinator::Next | Combinator::Later => self.element_before(at),
            };
            let Some(next) = next else { break };
            if self.meets_from(outer, next, states) {
                return true;
            }
            if matches!(relation, Combinator::Child | Combinator::Next) {
                break;
            }
            at = next;
        }
        states.truncate(known);
        false
    }

    fn passes(&self, test: &Test, index: usize, states: &mut Vec<State>) -> bool {
        let node = &self.nodes[index];
        let NodeKind::Element {
            name, attributes, ..
        } = &node.kind
        else {
            return false;
        };
        let attribute = |wanted: &str| {
            attributes
                .iter()
                .find(|(name, _)| name.eq_ignore_ascii_case(wanted))
                .map(|(_, value)| value.as_str())
        };
        let id = node.id;
        let takes = |states: &mut Vec<State>, name: &str| {
            let state = State {
                name: name.to_string(),
                element: id,
            };
            if !states.contains(&state) {
                states.push(state);
            }
            true
        };
        match test {
            Test::Tag(tag) => name.eq_ignore_ascii_case(tag),
            Test::Id(id) => attribute("id") == Some(id),
            Test::Class(class) => attribute("class")
                .is_some_and(|names| names.split_ascii_whitespace().any(|name| name == class)),
            Test::Attribute {
                name,
                operator,
                value,
                any_case,
            } => attribute(name).is_some_and(|has| {
                if *any_case {
                    compares(*operator, &has.to_lowercase(), &value.to_lowercase())
                } else {
                    compares(*operator, has, value)
                }
            }),
            Test::State(state) => takes(states, state),
            Test::Toggled(state) => attribute(state).is_some() || takes(states, state),
            // One that asks for no state says more of a design at rest than one that does.
            Test::Is(inside) => {
                let known = states.len();
                let mut taken: Option<Vec<State>> = None;
                for selector in inside {
                    let mut with = states.clone();
                    if self.meets(selector, index, &mut with)
                        && taken.as_ref().is_none_or(|best| with.len() < best.len())
                    {
                        taken = Some(with);
                    }
                }
                states.truncate(known);
                taken.map(|with| *states = with).is_some()
            }
            // At rest nothing is in a state, so `:not(:hover)` holds.
            Test::Not(inside) => !inside.iter().any(|selector| {
                let mut taken = Vec::new();
                self.meets(selector, index, &mut taken) && taken.is_empty()
            }),
            Test::Nth {
                step,
                offset,
                from_end,
                of_type,
            } => {
                let place = self.place_among(index, *from_end, *of_type);
                let past = place - offset;
                if *step == 0 {
                    past == 0
                } else {
                    past % step == 0 && past / step >= 0
                }
            }
            Test::Only { of_type } => {
                self.place_among(index, false, *of_type) == 1
                    && self.place_among(index, true, *of_type) == 1
            }
            Test::Empty => node
                .children
                .iter()
                .all(|&child| matches!(self.nodes[child].kind, NodeKind::Comment(_))),
            Test::Root => self.parent_element(index).is_none(),
            Test::Link => matches!(name.as_str(), "a" | "area") && attribute("href").is_some(),
        }
    }

    pub(super) fn parent_element(&self, index: usize) -> Option<usize> {
        self.nodes[index]
            .parent
            .filter(|&parent| matches!(self.nodes[parent].kind, NodeKind::Element { .. }))
    }

    fn siblings(&self, index: usize) -> impl DoubleEndedIterator<Item = usize> + '_ {
        let children: &[usize] = match self.nodes[index].parent {
            Some(parent) => &self.nodes[parent].children,
            None => &[],
        };
        children
            .iter()
            .copied()
            .filter(|&child| matches!(self.nodes[child].kind, NodeKind::Element { .. }))
    }

    fn element_before(&self, index: usize) -> Option<usize> {
        self.siblings(index)
            .take_while(|&sibling| sibling != index)
            .last()
    }

    /// Counted from 1, among the elements beside it or those of its name.
    fn place_among(&self, index: usize, from_end: bool, of_type: bool) -> i32 {
        let named = |at: usize| match &self.nodes[at].kind {
            NodeKind::Element { name, .. } => Some(name),
            _ => None,
        };
        let counts =
            |&sibling: &usize| sibling != index && (!of_type || named(sibling) == named(index));
        let others = if from_end {
            self.siblings(index)
                .rev()
                .take_while(|&sibling| sibling != index)
                .filter(counts)
                .count()
        } else {
            self.siblings(index)
                .take_while(|&sibling| sibling != index)
                .filter(counts)
                .count()
        };
        others as i32 + 1
    }
}

fn compares(operator: Option<char>, has: &str, value: &str) -> bool {
    match operator {
        None => true,
        Some('=') => has == value,
        Some('~') => has.split_ascii_whitespace().any(|word| word == value),
        Some('|') => {
            has == value
                || has
                    .strip_prefix(value)
                    .is_some_and(|rest| rest.starts_with('-'))
        }
        _ if value.is_empty() => false,
        Some('^') => has.starts_with(value),
        Some('$') => has.ends_with(value),
        _ => has.contains(value),
    }
}
