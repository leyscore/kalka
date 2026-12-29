// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A video as a paint: the clip beside its poster, and how it plays in a prototype. CSS shows the poster.
use crate::props;
use crate::{Fill, Kind, Scale};
use kalka_doc::{Doc, Id, name};
use serde_json::{Value, json};

/// How the video of a layer plays, as the official app keeps it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Playback {
    pub autoplay: bool,
    pub again: bool,
    pub muted: bool,
    pub controls: bool,
    /// The part that plays, in seconds; to the end when there is none.
    pub from: f32,
    pub to: Option<f32>,
}
impl Default for Playback {
    fn default() -> Playback {
        Playback { autoplay: true, again: true, muted: true, controls: false, from: 0.0, to: None }
    }
}
const PLAYBACK: &str = "videoPlayback";

impl Playback {
    pub fn of(d: &Doc, id: Id) -> Playback {
        let v = props::member(d, id, PLAYBACK).unwrap_or_default();
        let usual = Playback::default();
        let yes = |k: &str, or: bool| v[k].as_bool().unwrap_or(or);
        let seconds = |k: &str| v[k].as_f64().map(|n| n as f32).filter(|n| n.is_finite() && *n >= 0.0);
        let from = seconds("startTime").unwrap_or(0.0);
        Playback { autoplay: yes("autoplay", usual.autoplay), again: yes("loop", usual.again), muted: yes("muted", usual.muted), controls: yes("showControls", usual.controls), from, to: seconds("endTime").filter(|t| *t > from) }
    }
    /// The part of a clip of this many seconds that plays.
    pub fn part(self, long: f32) -> (f32, f32) {
        (self.from.min(long), self.to.unwrap_or(long).min(long))
    }
    /// Inside a step that is open.
    pub fn give(self, d: &mut Doc, id: Id) {
        let round = |n: f32| (f64::from(n) * 100.0).round() / 100.0;
        let v = json!({ "autoplay": self.autoplay, "loop": self.again, "muted": self.muted, "showControls": self.controls, "startTime": round(self.from), "endTime": self.to.map(round) });
        props::set(d, id, [(PLAYBACK, Some(v))])
    }
}

/// The video a layer plays.
#[derive(Clone, PartialEq, Debug)]
pub struct Painted {
    pub clip: String,
    /// The whole clip is seen, not cut to fill the layer.
    pub fits: bool,
    pub opacity: f32,
    pub play: Playback,
}
impl Painted {
    /// The topmost one a layer shows.
    pub fn of(d: &Doc, id: Id) -> Option<Painted> {
        // Asked for every layer of a screen: most say nothing of a video.
        if !d.attr(id, name::KALKA_PROPS).contains("videoHash") {
            return None;
        }
        let Value::Array(all) = props::member(d, id, "fills")? else { return None };
        let f = all.iter().rev().filter_map(Fill::of_json).find(|f| f.shown && f.clip().is_some())?;
        Some(Painted { clip: f.clip()?.into(), fits: f.scale == Scale::Fit, opacity: f.opacity, play: Playback::of(d, id) })
    }
}

/// The files a clip may be in: a document names it without how its file ends.
pub fn clip_files(clip: &str) -> impl Iterator<Item = String> + '_ {
    ["mp4", "webm", "mov", "ogv", "m4v"].into_iter().map(move |end| format!("assets/images/{clip}.{end}"))
}

impl Fill {
    /// The name of the clip: that of its file in `assets/images`, without how it ends.
    pub fn clip(&self) -> Option<&str> {
        self.raw.get("videoHash").and_then(Value::as_str).filter(|n| self.kind == Kind::Video && !n.is_empty() && n.bytes().all(|b| b.is_ascii_alphanumeric()))
    }
    /// Another clip and its poster, or only another poster.
    pub fn set_clip(&mut self, clip: Option<&str>, poster: String) {
        self.set_image(poster, None);
        self.become_kind(Kind::Video);
        if let Some(c) = clip {
            self.raw.insert("videoHash".into(), c.into());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Rules, Said, paint};

    #[test]
    fn a_video_keeps_its_clip_and_how_it_plays() {
        let mut d = Doc::new();
        let (page, _) = d.read_page("<body><div></div></body>");
        let id = d.layers(page).next().unwrap();
        assert_eq!(Playback::of(&d, id), Playback::default());
        let mut f = Fill::default();
        f.set_clip(Some("c1ed"), "../assets/images/p.jpg".into());
        let r = Rules::read(d.sheets());
        paint::set_fills(&mut d, &r, id, &[f], (10.0, 10.0), &mut |f| f.image.clone());
        let p = Playback { again: false, from: 1.5, to: Some(4.0), ..Playback::default() };
        p.give(&mut d, id);
        let r = Rules::read(d.sheets());
        let back = paint::fills(Said { doc: &d, rules: &r }, id);
        assert_eq!((back[0].kind, back[0].clip(), Playback::of(&d, id)), (Kind::Video, Some("c1ed"), p));
        assert!(d.style(id, "background-image").contains("p.jpg"));
        let seen = Painted::of(&d, id).unwrap();
        assert_eq!((&*seen.clip, seen.play, clip_files(&seen.clip).nth(1).as_deref()), ("c1ed", p, Some("assets/images/c1ed.webm")));
        // A name from a stranger is no path.
        let mut f = back[0].clone();
        f.raw.insert("videoHash".into(), "../../etc/passwd".into());
        assert_eq!(f.clip(), None)
    }
}
