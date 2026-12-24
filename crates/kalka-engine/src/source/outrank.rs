//! What an edit of an element is up against: the rules of its page that would hide what its
//! `style` attribute was just given, and those that the attribute would hide.

use std::collections::HashSet;

use super::edit::{declarations, spliced, Splice};
use super::media::{Media, Widths};
use super::rules::Placed;
use super::states::{related, Applied, Condition, Subject};
use super::{NodeKind, Refusal, Source};
use crate::json::Json;

/// How large what a page is seen in is.
pub struct Room<'a> {
    /// The width of its window.
    pub width: f64,
    /// The width inside elements that hold others, by id.
    pub boxes: &'a [(u32, f64)],
}

/// Elements a browser puts in a line of text, where a width and a height say nothing.
const INLINE: &[&str] = &[
    "a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "del", "dfn", "em", "font", "i", "ins",
    "kbd", "label", "mark", "output", "q", "s", "samp", "small", "span", "strong", "sub", "sup",
    "time", "u", "var",
];

/// Elements whose `width` and `height` attributes are sizes on the page.
const SIZED_BY_ATTRIBUTE: &[&str] = &["canvas", "embed", "iframe", "img", "object", "video"];

/// Where a page puts an element that is then a box, whatever its `display`.
fn is_out_of_line(name: &str, value: &str) -> bool {
    let value = value.to_ascii_lowercase();
    match name {
        "position" => matches!(value.as_str(), "absolute" | "fixed"),
        "float" => value != "none",
        _ => false,
    }
}

impl Source {
    /// What the page's rules say of an element at rest in this room, the last one winning: name,
    /// value and whether it is `!important`.
    fn ruled(&self, index: usize, room: &Room) -> Vec<(String, String, bool)> {
        let rules = self.placed_rules();
        self.ruled_by(&rules, &self.subjects(&rules), index, room)
    }

    /// [`Self::ruled`], by these rules alone, whose `subjects` are read already.
    fn ruled_by(
        &self,
        rules: &[Placed],
        subjects: &[Option<Subject>],
        index: usize,
        room: &Room,
    ) -> Vec<(String, String, bool)> {
        let mut told: Vec<(String, String, bool)> = Vec::new();
        for applied in self.applied_by(rules, subjects, index) {
            if applied.when.pseudo.is_none() && self.holds(&applied, index, room) {
                told.extend(rules[applied.place].declarations.iter().map(
                    |(name, value, important)| {
                        let name = self.text[name.clone()].to_ascii_lowercase();
                        (name, self.text[value.clone()].to_string(), *important)
                    },
                ));
            }
        }
        told.sort_by_key(|(_, _, important)| *important);
        told
    }

    /// [`Self::ruled`], with what its `style` attribute says.
    fn told(&self, index: usize, room: &Room) -> Vec<(String, String, bool)> {
        let rules = self.placed_rules();
        self.told_by(&rules, &self.subjects(&rules), index, room)
    }

    fn told_by(
        &self,
        rules: &[Placed],
        subjects: &[Option<Subject>],
        index: usize,
        room: &Room,
    ) -> Vec<(String, String, bool)> {
        let mut told = self.ruled_by(rules, subjects, index, room);
        let style = self.attribute(self.nodes[index].id, "style");
        let style = style.unwrap_or_default();
        told.extend(declarations(&style).into_iter().map(|said| {
            let name = style[said.name].to_ascii_lowercase();
            (name, style[said.value].to_string(), said.important)
        }));
        told.sort_by_key(|(_, _, important)| *important);
        told
    }

    /// What the page's rules and `style` attributes say at rest in this room of the properties
    /// `names`, for an element and all in it that they say something of, as JSON:
    /// `[[id, [[name, value]]]]`, the last one of a name winning.
    pub fn at_rest(&self, id: u32, names: &[&str], room: &Room) -> Option<String> {
        let index = self.index_of(id)?;
        let is_asked = |name: &str| names.iter().any(|asked| name.eq_ignore_ascii_case(asked));
        let mut rules = self.placed_rules();
        for rule in &mut rules {
            rule.declarations
                .retain(|(name, _, _)| is_asked(&self.text[name.clone()]));
        }
        rules.retain(|rule| !rule.declarations.is_empty());
        let subjects = self.subjects(&rules);
        let mut json = Json::new();
        json.begin_array();
        let mut inside = HashSet::from([index]);
        for at in index..self.nodes.len() {
            let is_inside = self.nodes[at]
                .parent
                .is_some_and(|parent| inside.contains(&parent));
            if at != index && !is_inside {
                continue;
            }
            inside.insert(at);
            let mut told = self.told_by(&rules, &subjects, at, room);
            told.retain(|(name, _, _)| is_asked(name));
            if told.is_empty() {
                continue;
            }
            json.begin_array();
            json.number(f64::from(self.nodes[at].id));
            json.begin_array();
            for (name, value, _) in told {
                json.begin_array();
                json.string(&name);
                json.string(&value);
                json.end_array();
            }
            json.end_array();
            json.end_array();
        }
        json.end_array();
        Some(json.finish())
    }

    /// The width inside the container an `@container` is about for an element.
    fn container_width(&self, index: usize, name: Option<&str>, room: &Room) -> Option<f64> {
        let mut around = self.nodes[index].parent;
        while let Some(at) = around {
            let told = self.told(at, room);
            let sized = |value: &str| {
                value
                    .split(|character: char| character == '/' || character.is_whitespace())
                    .any(|word| matches!(word, "inline-size" | "size"))
            };
            let is_container = told.iter().any(|(property, value, _)| {
                matches!(property.as_str(), "container-type" | "container") && sized(value)
            });
            let is_named = name.is_none_or(|name| {
                told.iter().any(|(property, value, _)| {
                    let names = value.split('/').next().unwrap_or_default();
                    matches!(property.as_str(), "container-name" | "container")
                        && names.split_whitespace().any(|word| word == name)
                })
            });
            if is_container && is_named {
                let id = self.nodes[at].id;
                return room
                    .boxes
                    .iter()
                    .find(|(known, _)| *known == id)
                    .map(|(_, width)| *width);
            }
            around = self.nodes[at].parent;
        }
        None
    }

    fn condition_holds(&self, condition: &Condition, index: usize, room: &Room) -> bool {
        let within = |widths: &Widths, width: f64| widths.hold(width);
        match &condition.media {
            Media::Always => true,
            Media::Widths(widths) => within(widths, room.width),
            // One nothing says the size of is taken to be as the page shows it.
            Media::Container(widths) => self
                .container_width(index, condition.container.as_deref(), room)
                .is_none_or(|width| within(widths, width)),
            Media::Other => condition.is_container(),
        }
    }

    /// Whether a rule applies to an element at rest in this room.
    fn holds(&self, applied: &Applied, index: usize, room: &Room) -> bool {
        applied.when.states.is_empty()
            && applied
                .conditions
                .iter()
                .all(|condition| self.condition_holds(condition, index, room))
    }

    /// Has the `style` attribute of an element, which was just given `property`, win over what
    /// the page's rules say of it at rest, and what they say of it otherwise win over the
    /// attribute: a button painted anew still changes under the pointer and in a narrow window.
    pub fn outrank(&mut self, id: u32, property: &str, room: &Room) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let rules: Vec<Placed> = self.placed_rules();
        let mut hidden: Vec<(usize, String)> = Vec::new();
        let mut is_hidden = false;
        for applied in self.applied(&rules, index) {
            if applied.when.pseudo.is_some() {
                continue;
            }
            let holds = self.holds(&applied, index, room);
            for (name, _, important) in &rules[applied.place].declarations {
                let name = &self.text[name.clone()];
                if !related(name, property) {
                    continue;
                }
                if holds {
                    is_hidden |= important;
                } else if !important {
                    hidden.push((applied.place, name.to_string()));
                }
            }
        }
        if hidden.is_empty() && !is_hidden {
            return Ok(());
        }
        // Marks change no rule's place.
        let mut next = self.clone();
        for (place, name) in hidden {
            next.mark_important(place, &name)?;
        }
        if is_hidden {
            next.insist(id, property)?;
        }
        *self = next;
        Ok(())
    }

    /// Marks what the `style` attribute of an element says of a property `!important`.
    fn insist(&mut self, id: u32, property: &str) -> Result<(), Refusal> {
        let Some(style) = self.attribute(id, "style") else {
            return Ok(());
        };
        let said = declarations(&style)
            .into_iter()
            .rfind(|said| style[said.name.clone()].eq_ignore_ascii_case(property));
        let Some(said) = said.filter(|said| !said.important) else {
            return Ok(());
        };
        let marked = spliced(
            &style,
            &Splice::insert(said.value.end, " !important".into()),
        );
        self.set_attribute(id, "style", Some(&marked))
    }

    /// Whether something other than its `style` attribute gives an element this side in a length.
    fn is_side_set(&self, index: usize, ruled: &[(String, String, bool)], side: &str) -> bool {
        let is_length = |value: &str| {
            let value = value.trim();
            value.starts_with(|first: char| first.is_ascii_digit() || first == '.')
                && !value.ends_with('%')
        };
        if let Some((_, value, _)) = ruled.iter().rfind(|(name, _, _)| name == side) {
            return is_length(value);
        }
        let NodeKind::Element { name, .. } = &self.nodes[index].kind else {
            return false;
        };
        SIZED_BY_ATTRIBUTE.contains(&name.as_str())
            && self
                .attribute(self.nodes[index].id, side)
                .is_some_and(|value| is_length(&value))
    }

    /// Has the size an element was just given show: one in a line of text becomes a box, and the
    /// side left alone, out of `sides`, stays as long though borders and padding now count in it.
    pub fn resize(&mut self, id: u32, sides: &[(&str, f64)], room: &Room) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let mut next = self.clone();
        if self.is_in_line(index, room) {
            next.set_style(id, "display", Some("inline-block"))?;
            next.outrank(id, "display", room)?;
        }
        let ruled = self.ruled(index, room);
        let counts_borders = ruled
            .iter()
            .rfind(|(name, _, _)| name == "box-sizing")
            .is_some_and(|(_, value, _)| value.eq_ignore_ascii_case("border-box"));
        let style = self.attribute(id, "style").unwrap_or_default();
        let said = |property: &str| {
            declarations(&style)
                .into_iter()
                .any(|said| style[said.name].eq_ignore_ascii_case(property))
        };
        if !counts_borders && said("box-sizing") {
            for (side, length) in sides {
                if !said(side) && self.is_side_set(index, &ruled, side) {
                    next.set_style(id, side, Some(&format!("{length}px")))?;
                    next.outrank(id, side, room)?;
                }
            }
        }
        *self = next;
        Ok(())
    }

    /// Whether an element is among the words of a line, where a size says nothing.
    fn is_in_line(&self, index: usize, room: &Room) -> bool {
        let NodeKind::Element { name, .. } = &self.nodes[index].kind else {
            return false;
        };
        if !INLINE.contains(&name.as_str()) && !name.contains('-') {
            return false;
        }
        let displayed = |told: &[(String, String, bool)]| {
            told.iter()
                .rfind(|(name, _, _)| name == "display")
                .map_or_else(
                    || "inline".to_string(),
                    |(_, value, _)| value.to_ascii_lowercase(),
                )
        };
        let told = self.told(index, room);
        let is_laid_out = self.nodes[index].parent.is_some_and(|around| {
            let display = displayed(&self.told(around, room));
            display.contains("flex") || display.contains("grid")
        });
        !is_laid_out
            && displayed(&told) == "inline"
            && !told
                .iter()
                .any(|(name, value, _)| is_out_of_line(name, value))
    }
}
