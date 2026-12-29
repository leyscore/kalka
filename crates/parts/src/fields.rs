// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What an instance changed is noted by field, under the names the official app gives them. This says
//! which fields a CSS property and an attribute set.
use kalka_doc::{Name, decls, name, set_decl};
use kalka_style::props;
use std::borrow::Cow;

pub(crate) type Fields = Vec<Cow<'static, str>>;

pub(crate) const TEXT: &str = "text";
pub(crate) const VISIBLE: &str = "visible";
/// An instance in an instance shows another component: which, is its link.
pub(crate) const SHOWS: &str = "componentId";
/// Then this one says which layer of the component it still stands for.
pub(crate) const STANDS_FOR: &str = "sourceComponentId";

pub(crate) fn of_css(prop: &str) -> Fields {
    match props::same_as(prop) {
        [] => vec![format!("css/{prop}").into()],
        all => all.iter().map(|f| Cow::Borrowed(*f)).collect(),
    }
}
pub(crate) fn of_attr(n: Name) -> Cow<'static, str> {
    match n {
        name::KALKA_NAME => "name".into(),
        name::HIDDEN => VISIBLE.into(),
        name::KALKA_LOCKED => "locked".into(),
        name::CLASS => "htmlClasses".into(),
        n => format!("attribute/{}", n.text()).into(),
    }
}
/// The attribute a field is, when it is one.
pub(crate) fn attr_of(field: &str) -> Option<Name> {
    Some(match field {
        "name" => name::KALKA_NAME,
        VISIBLE => name::HIDDEN,
        "locked" => name::KALKA_LOCKED,
        "htmlClasses" => name::CLASS,
        f => Name::of(f.strip_prefix("attribute/")?),
    })
}

/// Where a layer stands is its parent's affair: an instance does not take it from its component.
pub fn is_place(prop: &str) -> bool {
    matches!(prop, "position" | "left" | "top" | "right" | "bottom" | "inset" | "flex" | "flex-grow" | "flex-shrink" | "flex-basis" | "align-self" | "justify-self" | "order" | "z-index" | "transform" | "rotate")
        || ["margin", "grid-column", "grid-row", "grid-area"].iter().any(|p| prop.strip_prefix(p).is_some_and(|r| r.is_empty() || r.starts_with('-')))
}

/// Members of `data-kalka-props` that say what a layer is to its component. No instance takes them
/// from it, nor has them as changes of its own.
pub(crate) fn is_ours(member: &str) -> bool {
    matches!(
        member,
        SHOWS | "instanceOverrides"
            | "componentPropertyAssignments"
            | "componentPropertyDefinitions"
            | "componentPropertyValues"
            | "componentPropertyReferences"
            | "componentKey"
            | "librarySource"
            | "responsiveSource"
            | "sourceLibraryKey"
            | "symbolDescription"
            | "symbolLinks"
            | "isExposedInstance"
            | "componentCode"
            | "componentCodeUses"
            | "componentCodeIcons"
            | "codeGiven"
            | "codeSays"
            | "pluginData"
            | "style"
    )
}

/// The CSS properties that differ between two styles.
pub(crate) fn differing<'a>(old: &'a str, new: &'a str) -> Vec<&'a str> {
    let has = |s: &str, n: &str, v: &str| decls(s).filter(|d| d.0 == n).last().is_some_and(|d| d.1 == v);
    let mut out: Vec<&str> = decls(old).filter(|d| !has(new, d.0, d.1)).map(|d| d.0).collect();
    out.extend(decls(new).filter(|d| !has(old, d.0, d.1)).map(|d| d.0));
    out.sort_unstable();
    out.dedup();
    out
}

/// The style of a copy: its source's, with its own where `own` says so. A side the copy set itself
/// comes after the shorthand it takes from the source.
pub(crate) fn merge(source: &str, copy: &str, own: impl Fn(&str) -> bool) -> String {
    let mut out = String::with_capacity(source.len());
    let mut put = |n: &str, v: &str| {
        if !out.is_empty() {
            out.push_str("; ")
        }
        out.push_str(n);
        out.push_str(": ");
        out.push_str(v)
    };
    for (n, v) in decls(source) {
        if !own(n) {
            put(n, v)
        } else if let Some(mine) = decls(copy).filter(|d| d.0 == n).last() {
            put(n, mine.1)
        }
    }
    for (n, v) in decls(copy) {
        if own(n) && decls(source).all(|d| d.0 != n) {
            put(n, v)
        }
    }
    out
}

/// A style without the declarations `gone` says yes to.
pub(crate) fn without(style: &str, gone: impl Fn(&str) -> bool) -> String {
    let names: Vec<&str> = decls(style).map(|d| d.0).filter(|n| gone(n)).collect();
    names.into_iter().fold(style.to_string(), |s, n| set_decl(&s, n, ""))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_side_of_its_own_stays_when_the_rest_follows() {
        let own = |n: &str| n == "padding-top" || n == "color" || n == "left";
        assert_eq!(merge("padding: 10px; color: red; left: 1px", "padding: 8px; padding-top: 2px; color: blue", own), "padding: 10px; color: blue; padding-top: 2px");
        assert_eq!(differing("a: 1; b: 2; c: 3", "a: 1; b: 4; d: 5"), ["b", "c", "d"]);
        assert_eq!(without("left: 1px; color: red; margin-top: 2px", is_place), "color: red");
    }
}
