//! Grid frames, their children's alignment, and layout grids: `grid.ts` and
//! `convertLayoutGrids`.

use std::cmp::Ordering;

use super::record::{guid_string, Record};
use crate::json::Json;
use crate::kiwi::Value;

/// `mapGridChildAlign`.
pub fn child_align(value: Option<Value>) -> &'static str {
    match value.and_then(|value| value.text()) {
        Some("MIN") => "MIN",
        Some("CENTER") => "CENTER",
        Some("MAX") => "MAX",
        _ => "AUTO",
    }
}

/// A GUID as the grid's schema accepts it: two numbers.
fn guid(value: Option<Value>) -> Option<String> {
    let value = value?.object()?;
    value.get("sessionID")?.number().filter(|n| !n.is_nan())?;
    value.get("localID")?.number().filter(|n| !n.is_nan())?;
    guid_string(&value)
}

/// Fractional positions compare by UTF-16 code unit, as JavaScript compares strings.
fn by_position(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

/// The `entries` of a track list, or `None` when there are none to read.
fn entries<'a>(value: Option<Value<'a>>) -> Option<impl Iterator<Item = Value<'a>>> {
    value?.get("entries")?.items()
}

/// `gridTrackIds`: the track ids in their order, or none when any entry is malformed.
fn track_ids(positions: Option<Value>) -> Vec<String> {
    let Some(items) = entries(positions) else {
        return Vec::new();
    };
    let mut parsed = Vec::new();
    for entry in items {
        let id = guid(entry.get("id"));
        let position = entry.get("position").filter(|p| p.is_string());
        let (Some(id), Some(position)) = (id, position.and_then(|p| p.text())) else {
            return Vec::new();
        };
        parsed.push((id, position));
    }
    parsed.sort_by(|a, b| by_position(a.1, b.1));
    parsed.into_iter().map(|(id, _)| id).collect()
}

/// A track sizing: its type and its value, each optional.
type Sizing<'a> = (Option<&'a str>, Option<f64>);

/// A track's sizing as the grid's schema reads it; `Err` when it is malformed.
fn sizing(value: Option<Value>) -> Result<Option<Sizing>, ()> {
    let Some(value) = value else { return Ok(None) };
    let object = value.object().ok_or(())?;
    let ty = match object.get("type") {
        // An enum value the schema does not name reads as unset.
        None => None,
        Some(ty) if ty.is_unknown_enum() => None,
        Some(ty) => match ty.text() {
            Some(name @ ("FLEX" | "FIXED" | "HUG")) => Some(name),
            _ => return Err(()),
        },
    };
    let amount = match object.get("value") {
        None => None,
        Some(value) => Some(value.number().filter(|n| !n.is_nan()).ok_or(())?),
    };
    Ok(Some((ty, amount)))
}

/// Each track's chosen sizing by id, the larger one when set; empty when any entry is malformed.
fn track_sizes(sizes: Option<Value>) -> Vec<(String, Option<Sizing>)> {
    let Some(items) = entries(sizes) else {
        return Vec::new();
    };
    let mut parsed = Vec::new();
    for entry in items {
        let Some(id) = guid(entry.get("id")) else {
            return Vec::new();
        };
        let Some(size) = entry.get("trackSize").filter(|size| size.is_object()) else {
            return Vec::new();
        };
        let (Ok(min), Ok(max)) = (sizing(size.get("minSizing")), sizing(size.get("maxSizing")))
        else {
            return Vec::new();
        };
        parsed.push((id, max.or(min)));
    }
    parsed
}

/// `gridTracks`: the tracks along one axis, in order, as CSS sizes them.
fn write_tracks(json: &mut Json, positions: Option<Value>, sizes: Option<Value>) {
    let by_id = track_sizes(sizes);
    json.begin_array();
    for id in track_ids(positions) {
        // Entries with the same id: the last one wins, as a Map built from them keeps it.
        let chosen = by_id
            .iter()
            .rev()
            .find(|(entry, _)| *entry == id)
            .and_then(|(_, sizing)| *sizing);
        json.begin_object();
        match chosen {
            Some((Some("FIXED"), value)) => {
                json.key("sizing").string("FIXED");
                json.key("value").number(value.unwrap_or(0.0));
            }
            Some((Some("HUG"), _)) => {
                json.key("sizing").string("AUTO");
                json.key("value").number(0.0);
            }
            other => {
                let value = other.and_then(|(_, value)| value).filter(|v| *v > 0.0);
                json.key("sizing").string("FR");
                json.key("value").number(value.unwrap_or(1.0));
            }
        }
        json.end_object();
    }
    json.end_array();
}

/// `convertGridContainer`, for a grid frame.
pub fn write_container(json: &mut Json, record: &Record) {
    json.key("gridTemplateColumns");
    write_tracks(
        json,
        record.get("gridColumns"),
        record.get("gridColumnsSizing"),
    );
    json.key("gridTemplateRows");
    write_tracks(json, record.get("gridRows"), record.get("gridRowsSizing"));
    for key in ["gridColumnGap", "gridRowGap"] {
        let gap = record.number(key).filter(|v| v.is_finite()).unwrap_or(0.0);
        json.key(key).number(if gap > 0.0 { gap } else { 0.0 });
    }
}

/// `convertLayoutGrids`: the saved layout grids, copied as they are.
pub fn write_layout_grids(json: &mut Json, record: &Record) {
    json.key("layoutGrids");
    match record
        .get("layoutGrids")
        .filter(|grids| grids.items().is_some())
    {
        Some(grids) => json.value(&grids),
        None => json.begin_array().end_array(),
    };
}
