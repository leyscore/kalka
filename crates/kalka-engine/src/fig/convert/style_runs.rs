//! The styles a text sets on some of its characters, and its web links: `importStyleRuns` in
//! `packages/fig/src/node-change/style/runs.ts`.

use super::record::Record;
use super::text::{self, Measure};
use super::{font, paint};
use crate::json::Json;
use crate::kiwi::Value;

/// `importHyperlink`: a web link on a text or on some of its characters; links to layers are
/// not kept.
fn link<'a>(record: &Record<'a>) -> Option<&'a str> {
    record
        .get("hyperlink")?
        .get("url")?
        .text()
        .filter(|url| !url.is_empty())
}

/// `convertStyleOverride`: what one saved style sets.
struct Style<'a> {
    font_name: Option<Value<'a>>,
    font_size: Option<f64>,
    variations: Vec<(String, f64)>,
    features: Vec<(String, bool)>,
    letter_spacing: Option<f64>,
    line_height: Option<f64>,
    decoration: Option<&'a str>,
    decoration_style: Option<&'a str>,
    decoration_thickness: Option<Measure<'a>>,
    decoration_skip_ink: Option<bool>,
    underline_offset: Option<Measure<'a>>,
    decoration_fills: Option<Value<'a>>,
    link: Option<&'a str>,
    fills: Option<Value<'a>>,
}

impl<'a> Style<'a> {
    fn of(record: &Record<'a>, text_size: Option<f64>) -> Self {
        let font_size = record.number("fontSize");
        let size = font_size.or(text_size);
        let paints = |field: &'static str| {
            record.get(field).filter(|paints| {
                paints
                    .items()
                    .is_some_and(|mut items| items.next().is_some())
            })
        };
        let named = |field: &'static str| record.text(field).filter(|name| !name.is_empty());
        Style {
            font_name: record.get("fontName").filter(Value::is_object),
            font_size,
            variations: font::variations(record),
            features: font::features(record),
            letter_spacing: text::measure(record, "letterSpacing")
                .map(|spacing| text::letter_spacing_pixels(&spacing, size)),
            line_height: text::measure(record, "lineHeight")
                .and_then(|height| text::declared_line_height(&height, size)),
            decoration: named("textDecoration"),
            decoration_style: named("textDecorationStyle"),
            decoration_thickness: text::measure(record, "textDecorationThickness"),
            decoration_skip_ink: record.boolean("textDecorationSkipInk"),
            underline_offset: text::measure(record, "textUnderlineOffset"),
            decoration_fills: paints("textDecorationFillPaints"),
            link: link(record),
            fills: paints("fillPaints"),
        }
    }

    fn is_empty(&self) -> bool {
        self.font_name.is_none()
            && self.font_size.is_none()
            && self.variations.is_empty()
            && self.features.is_empty()
            && self.letter_spacing.is_none()
            && self.line_height.is_none()
            && self.decoration.is_none()
            && self.decoration_style.is_none()
            && self.decoration_thickness.is_none()
            && self.decoration_skip_ink.is_none()
            && self.underline_offset.is_none()
            && self.decoration_fills.is_none()
            && self.link.is_none()
            && self.fills.is_none()
    }

    /// Writes the style's fields but its link into the open object.
    fn write(&self, json: &mut Json) {
        if let Some(name) = &self.font_name {
            if let Some(family) = name.get("family").and_then(|family| family.text()) {
                json.key("fontFamily").string(family);
            }
            let style = name.get("style").and_then(|style| style.text());
            let style = style.unwrap_or_default();
            json.key("fontWeight")
                .number(f64::from(font::style_weight(style)));
            json.key("italic").bool(font::is_italic(style));
        }
        if let Some(size) = self.font_size {
            json.key("fontSize").number(size);
        }
        if !self.variations.is_empty() {
            font::write_variations(json, &self.variations);
        }
        if !self.features.is_empty() {
            font::write_features(json, &self.features);
        }
        if let Some(spacing) = self.letter_spacing {
            json.key("letterSpacing").number(spacing);
        }
        if let Some(height) = self.line_height {
            json.key("lineHeight").number(height);
        }
        if self.decoration.is_some() {
            json.key("textDecoration")
                .string(text::decoration(self.decoration));
        }
        if let Some(style) = self.decoration_style {
            json.key("textDecorationStyle").string(style);
        }
        if let Some(thickness) = &self.decoration_thickness {
            json.key("textDecorationThickness")
                .number_or_null(thickness.value);
        }
        if let Some(skip) = self.decoration_skip_ink {
            json.key("textDecorationSkipInk").bool(skip);
        }
        if let Some(offset) = &self.underline_offset {
            json.key("textUnderlineOffset").number_or_null(offset.value);
        }
        if self.decoration_fills.is_some() {
            json.key("textDecorationFills");
            paint::write_fills(json, self.decoration_fills);
        }
        if self.fills.is_some() {
            json.key("fills");
            paint::write_fills(json, self.fills);
        }
    }
}

/// The saved styles that set something, by their number: the last one of a number counts.
fn styles<'a>(record: &Record<'a>, data: &Value<'a>) -> Vec<(f64, Style<'a>)> {
    let text_size = record.number("fontSize");
    let table = data.get("styleOverrideTable");
    let mut styles: Vec<(f64, Style)> = Vec::new();
    for saved in table
        .and_then(|table| table.objects())
        .into_iter()
        .flatten()
        .flatten()
    {
        let saved = Record::nested(saved);
        let Some(number) = saved.number("styleID") else {
            continue;
        };
        let style = Style::of(&saved, text_size);
        if !style.is_empty() {
            styles.retain(|(seen, _)| *seen != number);
            styles.push((number, style));
        }
    }
    styles
}

/// `collectStyleRuns`: where each stretch of characters of one style starts, how long it is,
/// and its style. Style 0 is the text's own.
fn runs<'s, 'a>(
    data: &Value,
    styles: &'s [(f64, Style<'a>)],
) -> Vec<(usize, usize, &'s Style<'a>)> {
    let mut runs = Vec::new();
    if styles.is_empty() {
        return runs;
    }
    let mut end = |start: usize, end: usize, number: f64| {
        if number != 0.0 {
            if let Some((_, style)) = styles.iter().find(|(seen, _)| *seen == number) {
                runs.push((start, end - start, style));
            }
        }
    };
    let mut current: Option<(usize, f64)> = None;
    let mut length = 0;
    for id in data
        .get("characterStyleIDs")
        .and_then(|ids| ids.items())
        .into_iter()
        .flatten()
    {
        let number = id.number().unwrap_or(0.0);
        match current {
            Some((_, seen)) if seen == number => {}
            _ => {
                if let Some((start, seen)) = current {
                    end(start, length, seen);
                }
                current = Some((length, number));
            }
        }
        length += 1;
    }
    if let Some((start, seen)) = current {
        end(start, length, seen);
    }
    runs
}

fn write_run(
    json: &mut Json,
    start: usize,
    length: usize,
    style: Option<&Style>,
    link: Option<&str>,
) {
    json.begin_object();
    json.key("start").number(start as f64);
    json.key("length").number(length as f64);
    json.key("style").begin_object();
    if let Some(style) = style {
        style.write(json);
    }
    if let Some(url) = link.or(style.and_then(|style| style.link)) {
        json.key("hyperlink").begin_object();
        json.key("type").string("URL");
        json.key("value").string(url);
        json.end_object();
    }
    json.end_object();
    json.end_object();
}

pub fn write(json: &mut Json, record: &Record) {
    json.key("styleRuns").begin_array();
    if let Some(data) = record.get("textData") {
        let styles = styles(record, &data);
        let runs = runs(&data, &styles);
        // Figma's link on a whole text layer, which Kalka keeps on its characters
        // (`runsWithHyperlink`).
        let link = link(record);
        let characters = match link {
            Some(_) => text::characters(record).encode_utf16().count(),
            None => 0,
        };
        let link = link.filter(|_| characters > 0);
        let mut cursor = 0;
        for (start, length, style) in runs {
            if link.is_some() && start > cursor {
                write_run(json, cursor, start - cursor, None, link);
            }
            write_run(json, start, length, Some(style), link);
            cursor = start + length;
        }
        if cursor < characters && link.is_some() {
            write_run(json, cursor, characters - cursor, None, link);
        }
    }
    json.end_array();
}
