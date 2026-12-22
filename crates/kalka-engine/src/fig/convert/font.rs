//! A text's font: its family, weight and slant, variable axes and OpenType features, as
//! `convertTextProps` reads them with `font/variations.ts` and `font/features.ts`.

use super::record::Record;
use crate::json::Json;

/// `DEFAULT_FONT_FAMILY`.
const DEFAULT_FONT_FAMILY: &str = "Inter";

pub fn write(json: &mut Json, record: &Record) {
    let font_name = record.get("fontName");
    let field = |name: &'static str| font_name.and_then(|font| font.get(name)?.text());
    json.key("fontFamily")
        .string(field("family").unwrap_or(DEFAULT_FONT_FAMILY));
    let style = field("style");
    json.key("fontWeight")
        .number(f64::from(style_weight(style.unwrap_or_default())));
    json.key("italic").bool(style.is_some_and(is_italic));
    write_variations(json, &variations(record));
    write_features(json, &features(record));
}

/// Whether a font style's name says its letters slant.
pub fn is_italic(style: &str) -> bool {
    style.to_lowercase().contains("italic")
}

/// `FONT_WEIGHT_ALIASES`: the weights a style's name stands for, once lowercased and stripped.
fn named_weight(name: &str) -> Option<u16> {
    Some(match name {
        "thin" | "hairline" | "extrathin" | "ultrathin" => 100,
        "extralight" | "ultralight" => 200,
        "light" => 300,
        "regular" | "normal" | "book" | "roman" | "plain" => 400,
        "medium" => 500,
        "semibold" | "demibold" => 600,
        "bold" => 700,
        "extrabold" | "ultrabold" => 800,
        "black" | "heavy" => 900,
        _ => return None,
    })
}

/// `styleToWeight`: a weight written in the style's name, such as the 600 of "600 Italic",
/// else the weight its name stands for, else 400.
pub fn style_weight(style: &str) -> u16 {
    // `normalizeFontStyleName`: lowercase, the first slant word dropped, then only letters
    // and digits.
    let lower = style.to_lowercase();
    let slant = [lower.find("italic"), lower.find("oblique")]
        .into_iter()
        .flatten()
        .min()
        .map(|start| {
            let word = if lower[start..].starts_with("italic") {
                6
            } else {
                7
            };
            start..start + word
        });
    let normalized: Vec<u8> = lower
        .char_indices()
        .filter(|(index, _)| !slant.as_ref().is_some_and(|range| range.contains(index)))
        .map(|(_, ch)| ch)
        .filter(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit())
        .map(|ch| ch as u8)
        .collect();
    // The first `[1-9]00` with no digit right before or after it.
    let numeric = (0..normalized.len().saturating_sub(2)).find_map(|start| {
        let window = &normalized[start..start + 3];
        let standalone = (start == 0 || !normalized[start - 1].is_ascii_digit())
            && normalized
                .get(start + 3)
                .is_none_or(|next| !next.is_ascii_digit());
        (matches!(window[0], b'1'..=b'9') && &window[1..] == b"00" && standalone)
            .then(|| u16::from(window[0] - b'0') * 100)
    });
    numeric
        .or_else(|| named_weight(std::str::from_utf8(&normalized).unwrap_or_default()))
        .unwrap_or(400)
}

/// `figmaAxisTagToString`: a variable axis's four-letter tag, packed into a number.
fn axis_tag(tag: f64) -> String {
    let bits = if tag.is_finite() {
        tag.trunc().rem_euclid(4_294_967_296.0) as u32
    } else {
        0
    };
    bits.to_be_bytes().into_iter().map(char::from).collect()
}

/// `convertFontVariations`: the axes set by tag or by name, with a value.
pub fn variations(record: &Record) -> Vec<(String, f64)> {
    let mut variations = Vec::new();
    for variation in record
        .get("fontVariations")
        .and_then(|variations| variations.objects())
        .into_iter()
        .flatten()
        .flatten()
    {
        let Some(value) = variation.get("value").and_then(|value| value.number()) else {
            continue;
        };
        let axis = match variation.get("axisTag").and_then(|tag| tag.number()) {
            Some(tag) => axis_tag(tag),
            None => variation
                .get("axisName")
                .and_then(|name| name.text())
                .unwrap_or_default()
                .to_string(),
        };
        if !axis.is_empty() {
            variations.push((axis, value));
        }
    }
    variations
}

pub fn write_variations(json: &mut Json, variations: &[(String, f64)]) {
    json.key("fontVariations").begin_array();
    for (axis, value) in variations {
        json.begin_object();
        json.key("axis").string(axis);
        json.key("value").number(*value);
        json.end_object();
    }
    json.end_array();
}

/// `BOOLEAN_FEATURES`: the ligature and figure switches Figma saves as fields of their own.
const BOOLEAN_FEATURES: [(&str, &str); 6] = [
    ("fontVariantCommonLigatures", "LIGA"),
    ("fontVariantContextualLigatures", "CALT"),
    ("fontVariantDiscretionaryLigatures", "DLIG"),
    ("fontVariantHistoricalLigatures", "HLIG"),
    ("fontVariantOrdinal", "ORDN"),
    ("fontVariantSlashedZero", "ZERO"),
];

/// `ENUM_FEATURES`: the tags each value of Figma's numeric and capital fields turns on.
fn enum_feature_tags(field: &str, value: &str) -> &'static [&'static str] {
    match (field, value) {
        ("fontVariantNumericFigure", "LINING") => &["LNUM"],
        ("fontVariantNumericFigure", "OLDSTYLE") => &["ONUM"],
        ("fontVariantNumericSpacing", "PROPORTIONAL") => &["PNUM"],
        ("fontVariantNumericSpacing", "TABULAR") => &["TNUM"],
        ("fontVariantNumericFraction", "DIAGONAL") => &["FRAC"],
        ("fontVariantNumericFraction", "STACKED") => &["AFRC"],
        ("fontVariantCaps", "SMALL") => &["SMCP"],
        ("fontVariantCaps", "PETITE") => &["PCAP"],
        ("fontVariantCaps", "ALL_SMALL") => &["SMCP", "C2SC"],
        ("fontVariantCaps", "ALL_PETITE") => &["PCAP", "C2PC"],
        ("fontVariantCaps", "UNICASE") => &["UNIC"],
        ("fontVariantCaps", "TITLING") => &["TITL"],
        _ => &[],
    }
}

const ENUM_FEATURE_FIELDS: [&str; 4] = [
    "fontVariantNumericFigure",
    "fontVariantNumericSpacing",
    "fontVariantNumericFraction",
    "fontVariantCaps",
];

/// `convertFontFeatures`: each tag once, the first setting of it winning, in the order the
/// JavaScript code meets them.
pub fn features(record: &Record) -> Vec<(String, bool)> {
    let mut features: Vec<(String, bool)> = Vec::new();
    let mut add = |tag: &str, enabled: bool| {
        let tag = tag.to_uppercase();
        if !features.iter().any(|(seen, _)| *seen == tag) {
            features.push((tag, enabled));
        }
    };
    for (field, tag) in BOOLEAN_FEATURES {
        if let Some(enabled) = record.boolean(field) {
            add(tag, enabled);
        }
    }
    for field in ENUM_FEATURE_FIELDS {
        if let Some(value) = record.text(field) {
            for tag in enum_feature_tags(field, value) {
                add(tag, true);
            }
        }
    }
    for (field, enabled) in [
        ("toggledOnOTFeatures", true),
        ("toggledOffOTFeatures", false),
    ] {
        for tag in record
            .get(field)
            .and_then(|tags| tags.items())
            .into_iter()
            .flatten()
        {
            if let Some(tag) = tag.text() {
                add(tag, enabled);
            }
        }
    }
    features
}

pub fn write_features(json: &mut Json, features: &[(String, bool)]) {
    json.key("fontFeatures").begin_array();
    for (tag, enabled) in features {
        json.begin_object();
        json.key("tag").string(tag);
        json.key("enabled").bool(*enabled);
        json.end_object();
    }
    json.end_array();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_weights_as_style_to_weight_does() {
        for (style, weight) in [
            ("", 400),
            ("Bold", 700),
            ("Semi Bold Italic", 600),
            ("ExtraLight Oblique", 200),
            ("600", 600),
            ("Light 300", 300),
            ("W1000", 400),
            ("Italic", 400),
            ("Heavy", 900),
            ("Bold Italic Italic", 400),
        ] {
            assert_eq!(style_weight(style), weight, "{style}");
        }
    }

    #[test]
    fn spells_axis_tags() {
        assert_eq!(axis_tag(f64::from(u32::from_be_bytes(*b"wght"))), "wght");
    }
}
