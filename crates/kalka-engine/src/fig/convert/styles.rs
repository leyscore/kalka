//! The shared styles a layer uses or defines, and a video layer's playback: `styleRefId`,
//! `sharedStyleType` and `importVideoPlayback` (`packages/fig/src/node-change/video.ts`).

use super::basics::shared_style_type;
use super::record::{guid_string, Record};
use crate::json::Json;

/// The GUID Figma writes for a style reference that was cleared.
const UNSET: f64 = 4_294_967_295.0;

/// `styleRefId`: the referenced style's id, or `None` for no reference or a cleared one.
fn style_id(record: &Record, field: &'static str) -> Option<String> {
    let guid = record.get(field)?.get("guid")?.object()?;
    let session = guid.get("sessionID")?.number()?;
    let local = guid.get("localID")?.number()?;
    if session == UNSET && local == UNSET {
        return None;
    }
    guid_string(&guid)
}

pub fn write(json: &mut Json, record: &Record) {
    for (key, field) in [
        ("fillStyleId", "styleIdForFill"),
        ("strokeStyleId", "styleIdForStrokeFill"),
        ("textStyleId", "styleIdForText"),
        ("effectStyleId", "styleIdForEffect"),
        ("gridStyleId", "styleIdForGrid"),
    ] {
        match style_id(record, field) {
            Some(id) => json.key(key).string(&id),
            None => json.key(key).null(),
        };
    }
    match shared_style_type(record) {
        Some(ty) => json.key("sharedStyleType").string(ty),
        None => json.key("sharedStyleType").null(),
    };
    write_video_playback(json, record);
}

/// A time Figma keeps in whole milliseconds, in seconds; a missing or zero one is unset.
fn seconds(ms: Option<f64>) -> Option<f64> {
    ms.filter(|ms| ms.is_finite() && *ms > 0.0)
        .map(|ms| ms / 1000.0)
}

/// `importVideoPlayback`: `null` plays as Figma's defaults do; an end of 0 plays to the end.
fn write_video_playback(json: &mut Json, record: &Record) {
    json.key("videoPlayback");
    let Some(playback) = record.get("videoPlayback").and_then(|p| p.object()) else {
        json.null();
        return;
    };
    let flag = |name: &'static str| playback.get(name).and_then(|v| v.boolean()) == Some(true);
    let time = |name: &'static str| seconds(playback.get(name).and_then(|v| v.number()));
    let start = time("startTimeMs").unwrap_or(0.0);
    let end = time("endTimeMs").filter(|end| *end > start);
    json.begin_object()
        .key("autoplay")
        .bool(flag("autoplay"))
        .key("loop")
        .bool(flag("mediaLoop"))
        .key("muted")
        .bool(flag("muted"))
        .key("showControls")
        .bool(flag("showControls"))
        .key("startTime")
        .number(start)
        .key("endTime")
        .number_or_null(end)
        .end_object();
}
