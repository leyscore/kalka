//! Ruler guides on a page: `importCanvasGuides`.

use super::record::{js_number, Record};
use crate::json::Json;

pub fn write(json: &mut Json, record: &Record) {
    json.key("guides").begin_array();
    let guides = record.get("guides").and_then(|guides| guides.items());
    for (index, guide) in guides.into_iter().flatten().enumerate() {
        let Some(guide) = guide.object() else {
            continue;
        };
        let Some(offset) = guide
            .get("offset")
            .and_then(|offset| offset.number())
            .filter(|offset| offset.is_finite())
        else {
            continue;
        };
        let axis = match guide.get("axis").and_then(|axis| axis.text()) {
            Some("X") => "x",
            Some("Y") => "y",
            _ => continue,
        };
        let fig_guid = guide.get("guid").and_then(|value| {
            let guid = value.object()?;
            let session = guid.get("sessionID")?.number().filter(|n| n.is_finite())?;
            let local = guid.get("localID")?.number().filter(|n| n.is_finite())?;
            Some((value, session, local))
        });
        json.begin_object();
        match fig_guid {
            Some((_, session, local)) => json.key("id").string(&format!(
                "fig-guide:{}:{}",
                js_number(session),
                js_number(local)
            )),
            None => json.key("id").string(&format!("guide:{index}")),
        };
        json.key("axis").string(axis);
        json.key("position").number(offset);
        if let Some((guid, _, _)) = fig_guid {
            json.key("figGuid").value(&guid);
        }
        json.end_object();
    }
    json.end_array();
}
