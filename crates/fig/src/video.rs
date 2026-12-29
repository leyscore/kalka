// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Videos. CSS shows the poster, a frame of the clip; the clip and how it plays stay beside the layer, as
//! the official app keeps them: `fills`, one of them of the type `VIDEO`, and `videoPlayback`.
use crate::css::{Color, Mat};
use crate::kiwi::{Key, Val, key};
use crate::library::Props;
use crate::paint::{blend, is_gradient, kind, opacity, shows, stop};
use crate::record::{Fields, Fig};
use serde_json::{Value, json};

fn matrix_json(m: Mat) -> Value {
    json!({ "m00": m.a, "m01": m.c, "m02": m.e, "m10": m.b, "m11": m.d, "m12": m.f })
}

impl Fig {
    /// The name of a picture or a clip: its file's in the document, without what it is.
    fn media_name(&self, p: Val, what: Key) -> &str {
        let file = self.media(p, what).rsplit('/').next().unwrap_or_default();
        file.split('.').next().unwrap_or_default()
    }

    /// A paint as the official app writes it.
    fn paint_json(&self, p: Val) -> Value {
        let kind = kind(p);
        let color = if kind == "SOLID" { Color::of(p.get(key::color)) } else { Color { r: 0.0, g: 0.0, b: 0.0, a: 0.0 } };
        let mut out = json!({ "type": kind, "visible": shows(p), "opacity": opacity(p), "color": color.json() });
        if !blend(p.get(key::blendMode)).is_empty() {
            out["blendMode"] = json!(p.get(key::blendMode).word())
        }
        if matches!(kind, "IMAGE" | "VIDEO") {
            for (name, what) in [("imageHash", key::image), ("videoHash", key::video)] {
                let file = self.media_name(p, what);
                if !file.is_empty() {
                    out[name] = json!(file)
                }
            }
            let mode = p.get(key::imageScaleMode).word();
            out["imageScaleMode"] = json!(match mode { "FIT" | "TILE" => mode, "STRETCH" => "CROP", _ => "FILL" });
            if mode == "STRETCH" {
                out["imageTransform"] = matrix_json(Mat::of(p.get(key::transform)))
            }
        }
        if is_gradient(p) {
            let stops = p.get(key::stops).items().map(stop).map(|(at, c)| json!({ "color": c.json(), "position": at }));
            out["gradientStops"] = stops.collect();
            out["gradientTransform"] = matrix_json(Mat::of(p.get(key::transform)))
        }
        out
    }
}

impl Fields<'_> {
    /// What CSS cannot say of a layer painted with a video.
    pub fn video_props(self, out: &mut Props) {
        let fills = || self.get(key::fillPaints).items();
        if !fills().any(|p| kind(p) == "VIDEO") {
            return;
        }
        out.insert("fills".into(), fills().map(|p| self.f.paint_json(p)).collect());
        let v = self.get(key::videoPlayback);
        if !v.is() {
            return;
        }
        let yes = |k| v.get(k).yes(false);
        let seconds = |k| v.get(k).num(0.0) / 1000.0;
        let (from, to) = (seconds(key::startTimeMs).max(0.0), seconds(key::endTimeMs));
        let end = if to > from { json!(to) } else { Value::Null };
        let play = json!({ "autoplay": yes(key::autoplay), "loop": yes(key::mediaLoop), "muted": yes(key::muted), "showControls": yes(key::showControls), "startTime": from, "endTime": end });
        out.insert("videoPlayback".into(), play);
    }
}
