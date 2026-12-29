// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The custom property a variable gets from its name.
use super::VariableKind;

/// `stem`, or the first of `stem 2`, `stem 3` that is not taken.
pub(super) fn free(stem: &str, gap: &str, taken: impl Fn(&str) -> bool) -> String {
    if !taken(stem) {
        return stem.into();
    }
    (2..).map(|n| format!("{stem}{gap}{n}")).find(|n| !taken(n)).unwrap_or_default()
}

/// Lower case words with dashes between: `brandPrimary` is `brand-primary`, `H1` is `h1`.
pub fn slug(s: &str) -> String {
    let mut out = String::new();
    let (mut was_lower, mut gap) = (false, false);
    for c in s.chars() {
        if !c.is_ascii_alphanumeric() && c.is_ascii() {
            (gap, was_lower) = (true, false);
            continue;
        }
        if (gap || c.is_ascii_uppercase() && was_lower) && !out.is_empty() {
            out.push('-')
        }
        gap = false;
        was_lower = c.is_ascii_lowercase();
        out.push(c.to_ascii_lowercase())
    }
    out
}

/// The spaces Tailwind makes utilities from, and what groups of variables call them.
const SPACES: [(&str, &[&str]); 16] = [
    ("color", &["color", "colors", "colour", "colours"]),
    ("spacing", &["spacing", "space"]),
    ("radius", &["radius", "radii", "rounded", "corner", "corners"]),
    ("text", &["text", "font-size"]),
    ("leading", &["leading", "line-height"]),
    ("tracking", &["tracking", "letter-spacing"]),
    ("font-weight", &["font-weight", "weight"]),
    ("font", &["font", "fonts", "font-family"]),
    ("shadow", &["shadow", "shadows"]),
    ("blur", &["blur"]),
    ("container", &["container"]),
    ("breakpoint", &["breakpoint"]),
    ("ease", &["ease"]),
    ("animate", &["animate"]),
    ("aspect", &["aspect"]),
    ("perspective", &["perspective"]),
];
fn space_of(group: &str) -> Option<&'static str> {
    SPACES.iter().find(|s| s.1.contains(&group)).map(|s| s.0)
}
/// Whether Tailwind makes utilities from a custom property.
pub(super) fn is_theme(prop: &str) -> bool {
    let p = prop.trim_start_matches("--");
    SPACES.iter().any(|s| p.strip_prefix(s.0).is_some_and(|r| r.starts_with('-')))
}

fn extends(name: &str, start: &str) -> bool {
    name.strip_prefix(start).is_some_and(|r| r.is_empty() || r.starts_with('-'))
}

/// `Gray/50` is `color-gray-50` for a colour. A group that the next word repeats is left out.
pub fn css_name(name: &str, kind: VariableKind) -> String {
    let mut parts: Vec<String> = name.split('/').map(slug).filter(|s| !s.is_empty()).collect();
    if parts.is_empty() {
        parts.push("token".into())
    }
    let own = space_of(&parts[0]);
    let space = if kind == VariableKind::Color { Some("color") } else { own };
    if space.is_some() && space == own && parts.len() > 1 {
        parts.remove(0);
    }
    let kept = (0..parts.len()).filter(|i| parts.get(i + 1).is_none_or(|next| !extends(next, &parts[*i])));
    let out = kept.map(|i| parts[i].as_str()).collect::<Vec<_>>().join("-");
    match space {
        Some(s) if !extends(&out, s) => format!("{s}-{out}"),
        _ => out,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_become_custom_properties() {
        use VariableKind::*;
        for (name, kind, css) in [
            ("Gray/50", Color, "color-gray-50"),
            ("Colors/Brand/primaryDark", Color, "color-brand-primary-dark"),
            ("Space/small", Number, "spacing-small"),
            ("Corner radius/md", Number, "corner-radius-md"),
            ("radii/md", Number, "radius-md"),
            ("font size/H1", Number, "text-h1"),
            ("button/button-height", Number, "button-height"),
            ("  /", Text, "token"),
            ("Écran/Été", Text, "Écran-Été"),
            ("color", Color, "color"),
        ] {
            assert_eq!(css_name(name, kind), css, "{name}")
        }
        assert!(is_theme("--font-weight-bold") && is_theme("--text-sm") && !is_theme("--title") && !is_theme("--texture"))
    }
}
