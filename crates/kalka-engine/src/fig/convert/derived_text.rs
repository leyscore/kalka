//! The layout Figma saved for a text, and its glyphs: `derived-text/data.ts` and
//! `derived-text/glyphs.ts`.
//!
//! A glyph's outline stays in the message's blobs: the answer names it by its blob's index, and
//! the reader takes the bytes from the blobs it already has.

use super::record::Record;
use crate::json::Json;
use crate::kiwi::Object;

/// The saved layout: `derivedTextData`, or, in files from before it, the same fields kept in
/// `textData` beside the characters.
pub type SavedLayout<'a> = Object<'a>;

/// `savedTextLayout`.
pub fn saved_layout<'a>(record: &Record<'a>) -> Option<SavedLayout<'a>> {
    if let Some(data) = record.get("derivedTextData") {
        return data.object();
    }
    let data = record.get("textData")?.object()?;
    let has_lines = data
        .get("baselines")
        .and_then(|lines| lines.items())
        .is_some_and(|mut lines| lines.next().is_some());
    (data.get("layoutSize").is_some() || has_lines).then_some(data)
}

/// One saved glyph, placed in the layer's space.
pub struct Glyph {
    /// The index of the blob holding its outline.
    pub blob: usize,
    pub x: f64,
    pub y: f64,
    pub font_size: Option<f64>,
    pub first_character: Option<f64>,
    pub rotation: Option<f64>,
    /// In pixels: the saved advance in ems times the font size.
    pub advance: Option<f64>,
}

/// `isUnshapedKalkaText`: text Kalka wrote with no glyphs laid out at the layer's width, as one
/// unwrapped line with a character offset map one entry longer than the text.
fn is_unshaped_kalka_text(layout: &SavedLayout, characters: &str) -> bool {
    let offsets = layout
        .get("logicalIndexToCharacterOffsetMap")
        .and_then(|map| map.items())
        .map(|map| map.count());
    if offsets != Some(characters.encode_utf16().count() + 1) {
        return false;
    }
    let mut baselines = layout
        .get("baselines")
        .and_then(|lines| lines.items())
        .into_iter()
        .flatten();
    let (Some(baseline), None) = (baselines.next(), baselines.next()) else {
        return false;
    };
    let baseline_y = baseline.get("position").and_then(|p| p.get("y")?.number());
    layout
        .get("glyphs")
        .and_then(|glyphs| glyphs.objects())
        .into_iter()
        .flatten()
        .all(|glyph| {
            glyph.ok().is_some_and(|glyph| {
                let rotation = glyph
                    .get("rotation")
                    .and_then(|r| r.number())
                    .unwrap_or(0.0);
                let y = glyph.get("position").and_then(|p| p.get("y")?.number());
                rotation == 0.0 && y.is_some() && y == baseline_y
            })
        })
}

/// `convertFigmaDerivedTextGlyphs`: the saved glyphs, or none when the layout was written
/// without outlines, or with some missing, which would draw text with gaps.
pub fn glyphs(layout: Option<&SavedLayout>, blob_count: usize, characters: &str) -> Vec<Glyph> {
    let Some(layout) = layout else {
        return Vec::new();
    };
    if is_unshaped_kalka_text(layout, characters) {
        return Vec::new();
    }
    let mut glyphs = Vec::new();
    for glyph in layout
        .get("glyphs")
        .and_then(|glyphs| glyphs.objects())
        .into_iter()
        .flatten()
    {
        let Ok(glyph) = glyph else {
            return Vec::new();
        };
        let number = |name: &'static str| glyph.get(name).and_then(|value| value.number());
        let blob = number("commandsBlob")
            .filter(|index| *index < blob_count as f64)
            .map(|index| index as usize);
        let position = glyph.get("position");
        let coordinate = |axis: &'static str| position.and_then(|p| p.get(axis)?.number());
        let (Some(blob), Some(x), Some(y)) = (blob, coordinate("x"), coordinate("y")) else {
            return Vec::new();
        };
        let font_size = number("fontSize");
        // Kiwi keeps the advance in ems; files that leave it out leave decorations to the
        // layer's width.
        let advance = match (number("advance"), font_size) {
            (Some(advance), Some(size)) => Some(advance * size).filter(|value| value.is_finite()),
            _ => None,
        };
        glyphs.push(Glyph {
            blob,
            x,
            y,
            font_size,
            first_character: number("firstCharacter"),
            rotation: number("rotation"),
            advance,
        });
    }
    glyphs
}

pub fn write_glyphs(json: &mut Json, glyphs: &[Glyph]) {
    json.key("derivedTextGlyphs").begin_array();
    for glyph in glyphs {
        json.begin_object();
        json.key("commandsBlob").blob(glyph.blob);
        json.key("x").number(glyph.x);
        json.key("y").number(glyph.y);
        for (key, value) in [
            ("fontSize", glyph.font_size),
            ("firstCharacter", glyph.first_character),
            ("rotation", glyph.rotation),
            ("advance", glyph.advance),
        ] {
            if let Some(value) = value {
                json.key(key).number(value);
            }
        }
        json.end_object();
    }
    json.end_array();
}
