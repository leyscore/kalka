// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The film of a page: some of its frames one after the other, how each comes after the last, and the sounds over
//! them. It is one attribute of the page, so that a frame moved, renamed or drawn again stays in its place in the film,
//! and one taken away leaves it.
use crate::keys::{LAST, Pace};
use crate::model::Way;
use crate::words;
use kalka_doc::{Doc, Id, Name};
use kalka_style::props::{Members, num, num_of, text_of};
use serde_json::{Value, json};

/// A scene is never shorter, in milliseconds, nor longer.
pub const SHORTEST: u32 = 200;
pub const LONGEST: u32 = LAST;
/// The slowest way from one to the next.
pub const SLOWEST: u32 = 10_000;
/// How long one is before anyone says it, when nothing in it moves.
pub const USUAL: u32 = 3000;
/// Sounds are not looked for further than this.
pub const FAR: u32 = 3_600_000;
const MOST: usize = 500;

fn attr() -> Name {
    Name::of("data-kalka-film")
}

words! {
    /// How a scene comes after another.
    How {
        Cut "cut" "Straight cut",
        Fade "fade" "Dissolve",
        /// The layers both have go from one place to the other.
        Follow "follow" "Match layers",
        Push "push" "Push",
        Cover "cover" "Cover",
        Zoom "zoom" "Zoom",
    }
}
impl How {
    pub fn has_way(self) -> bool {
        matches!(self, How::Push | How::Cover)
    }
}

/// How a scene is placed over the film while one follows another: how far, as parts of the film's sides, how large,
/// and how much it is seen.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Aside {
    pub x: f32,
    pub y: f32,
    pub scale: f32,
    pub opacity: f32,
}
impl Aside {
    pub const NONE: Aside = Aside { x: 0.0, y: 0.0, scale: 1.0, opacity: 1.0 };
}

/// The way from the scene before.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Into {
    pub how: How,
    pub way: Way,
    /// How long it takes, in milliseconds.
    pub long: u32,
    pub pace: Pace,
}
impl Default for Into {
    fn default() -> Into {
        Into { how: How::Cut, way: Way::Left, long: 600, pace: Pace::Both }
    }
}
impl Into {
    /// Where the scene that leaves is, then the one that comes, which is drawn over it. `t` is how far they are, and
    /// goes past 1 with a spring.
    pub fn at(&self, t: f32) -> (Aside, Aside) {
        let (x, y) = self.way.step();
        let by = |k: f32| Aside { x: x * k, y: y * k, ..Aside::NONE };
        let seen = |v: f32| v.clamp(0.0, 1.0);
        match self.how {
            How::Cut => (Aside { opacity: 0.0, ..Aside::NONE }, Aside::NONE),
            // What comes covers what was: both half seen would let the ground through.
            How::Fade => (Aside::NONE, Aside { opacity: seen(t), ..Aside::NONE }),
            How::Follow => (Aside::NONE, Aside::NONE),
            How::Push => (by(t), by(t - 1.0)),
            // The one under goes less far, as if further away.
            How::Cover => (by(0.25 * t), by(t - 1.0)),
            How::Zoom => (Aside { scale: 1.0 + 0.35 * t, ..Aside::NONE }, Aside { scale: 0.8 + 0.2 * t, opacity: seen(1.6 * t), ..Aside::NONE }),
        }
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Scene {
    pub frame: Id,
    /// How long it is, in milliseconds.
    pub long: u32,
    pub into: Into,
}

/// A sound over the film, or a part of one. Times are in milliseconds.
#[derive(Clone, PartialEq, Debug)]
pub struct Sound {
    /// Its file, among those of the document.
    pub file: String,
    pub name: String,
    /// The line it is on: those of a line are one after the other.
    pub line: u32,
    pub at: u32,
    /// Where it starts in its file.
    pub from: u32,
    pub long: u32,
    /// 1 is as loud as its file.
    pub loud: f32,
    /// How long it takes to come, and to leave.
    pub rise: u32,
    pub fall: u32,
}
impl Sound {
    pub fn ends(&self) -> u32 {
        self.at.saturating_add(self.long)
    }
    /// How loud it is at a moment of a film that is `over` then; nothing when it is not heard. It is gone by the end
    /// of the film, however long it is.
    pub fn loud_at(&self, ms: f32, over: u32) -> f32 {
        let (since, left) = (ms - self.at as f32, self.ends().min(over) as f32 - ms);
        if since < 0.0 || left <= 0.0 {
            return 0.0;
        }
        let part = |t: f32, of: u32| if of == 0 { 1.0 } else { (t / of as f32).min(1.0) };
        self.loud * part(since, self.rise) * part(left, self.fall)
    }
    fn meets(&self, o: &Sound) -> bool {
        self.line == o.line && self.at < o.ends() && o.at < self.ends()
    }
}

/// What is on show at a moment.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Moment {
    /// The scene, by its place, and how far in it, in milliseconds.
    pub scene: usize,
    pub ms: f32,
    /// How far the way from the one before is, while there is one.
    pub into: Option<f32>,
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Scenes {
    pub all: Vec<Scene>,
    pub sounds: Vec<Sound>,
}
impl Scenes {
    pub fn read(d: &Doc, page: usize) -> Scenes {
        let Some(p) = d.pages().get(page) else { return Scenes::default() };
        let s = d.attr(p.body, attr());
        if s.is_empty() {
            return Scenes::default();
        }
        let m: Members = serde_json::from_str(s).unwrap_or_default();
        let list = |k: &str| m.get(k).and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_object).take(MOST);
        let time = |m: &Members, k: &str| num_of(m.get(k), 0.0).clamp(0.0, FAR as f32).round() as u32;
        let mut out = Scenes::default();
        for m in list("scenes") {
            // One of another page is not lost: it was moved there, and may come back.
            let Some(frame) = d.by_kalka_id(text_of(m, "frame")).filter(|f| d.parent(*f) == Some(p.body)) else { continue };
            if out.place_of(frame).is_some() {
                continue;
            }
            let into = Into {
                how: How::of(text_of(m, "how")).unwrap_or(How::Cut),
                way: Way::of(text_of(m, "way")).unwrap_or(Way::Left),
                long: num_of(m.get("into"), 600.0).clamp(0.0, SLOWEST as f32).round() as u32,
                pace: Pace::read(text_of(m, "pace")).unwrap_or(Pace::Both),
            };
            out.all.push(Scene { frame, long: time(m, "ms").clamp(SHORTEST, LONGEST), into })
        }
        for m in list("sounds") {
            let s = Sound {
                file: text_of(m, "file").into(),
                name: text_of(m, "name").into(),
                line: num_of(m.get("line"), 0.0).clamp(0.0, 99.0) as u32,
                at: time(m, "at"),
                from: time(m, "from"),
                long: time(m, "ms"),
                loud: num_of(m.get("volume"), 1.0).clamp(0.0, 2.0),
                rise: time(m, "fadeIn"),
                fall: time(m, "fadeOut"),
            };
            if !s.file.is_empty() && s.long > 0 {
                out.sounds.push(s)
            }
        }
        out
    }
    pub fn write(&self, d: &mut Doc, page: usize) {
        let Some(body) = d.pages().get(page).map(|p| p.body) else { return };
        if self.all.is_empty() && self.sounds.is_empty() {
            return if d.has_attr(body, attr()) { d.remove_attr(body, attr()) };
        }
        let scenes: Vec<Value> = self
            .all
            .iter()
            .map(|s| {
                let mut m = json!({"frame": crate::links::id_of(d, s.frame), "ms": s.long});
                if s.into != Into::default() {
                    let i = &s.into;
                    m["how"] = i.how.word().into();
                    m["into"] = i.long.into();
                    m["pace"] = i.pace.word().into();
                    m["way"] = i.way.word().into()
                }
                m
            })
            .collect();
        let sound = |s: &Sound| json!({"at": s.at, "fadeIn": s.rise, "fadeOut": s.fall, "file": s.file, "from": s.from, "line": s.line, "ms": s.long, "name": s.name, "volume": num(s.loud)});
        let to = json!({"scenes": scenes, "sounds": self.sounds.iter().map(sound).collect::<Vec<_>>()}).to_string();
        if d.attr(body, attr()) != to {
            d.set_attr(body, attr(), &to)
        }
    }

    pub fn place_of(&self, frame: Id) -> Option<usize> {
        self.all.iter().position(|s| s.frame == frame)
    }
    /// When a scene starts.
    pub fn start(&self, scene: usize) -> u32 {
        self.all.iter().take(scene).map(|s| s.long).sum()
    }
    /// When the last scene is over: a sound that goes on is cut there.
    pub fn ends(&self) -> u32 {
        self.start(self.all.len())
    }
    /// How long the way to a scene is, in milliseconds: never longer than it, and nothing before the first.
    pub fn way_to(&self, scene: usize) -> f32 {
        let Some(s) = self.all.get(scene).filter(|s| scene > 0 && s.into.how != How::Cut) else { return 0.0 };
        s.into.long.min(s.long) as f32
    }
    /// The last moment is that of the last scene.
    pub fn at(&self, ms: f32) -> Option<Moment> {
        let mut from = 0;
        let last = self.all.len().checked_sub(1)?;
        for (scene, s) in self.all.iter().enumerate() {
            if scene == last || ms < (from + s.long) as f32 {
                let ms = (ms - from as f32).clamp(0.0, s.long as f32);
                return Some(self.within(scene, ms));
            }
            from += s.long
        }
        None
    }
    /// A moment of a scene.
    pub fn within(&self, scene: usize, ms: f32) -> Moment {
        let way = self.way_to(scene);
        let into = (ms < way).then(|| self.all[scene].into.pace.at(ms / way));
        Moment { scene, ms, into }
    }
    /// Puts a scene elsewhere among the others.
    pub fn shift(&mut self, from: usize, to: usize) {
        if from < self.all.len() {
            let s = self.all.remove(from);
            self.all.insert(to.min(self.all.len()), s)
        }
    }
    /// How many lines the sounds take.
    pub fn lines(&self) -> u32 {
        self.sounds.iter().map(|s| s.line + 1).max().unwrap_or(0)
    }
    /// A sound that would be over another one goes to the first line under it that has room.
    pub fn settle(&mut self, i: usize) {
        let Some(mut s) = self.sounds.get(i).cloned() else { return };
        while self.sounds.iter().enumerate().any(|(j, o)| j != i && s.meets(o)) {
            s.line += 1
        }
        self.sounds[i] = s
    }
    /// No line is left empty.
    pub fn close_up(&mut self) {
        let mut all: Vec<u32> = self.sounds.iter().map(|s| s.line).collect();
        all.sort_unstable();
        all.dedup();
        for s in &mut self.sounds {
            s.line = all.partition_point(|l| *l < s.line) as u32
        }
    }
    /// Cuts a sound in two at a moment of the film.
    pub fn split(&mut self, i: usize, ms: u32) -> bool {
        let Some(s) = self.sounds.get_mut(i).filter(|s| s.at < ms && ms < s.ends()) else { return false };
        let first = ms - s.at;
        let rest = Sound { at: ms, from: s.from + first, long: s.long - first, rise: 0, ..s.clone() };
        (s.long, s.fall) = (first, 0);
        self.sounds.insert(i + 1, rest);
        true
    }
}

/// How long a frame is as a scene: what moves in it, then a moment to see it.
pub fn natural(d: &Doc, frame: Id) -> u32 {
    let rows = crate::line::rows(d, frame, &[], |_| None);
    match crate::line::last(&rows) {
        0 => USUAL,
        ends => (ends + 800).next_multiple_of(100).clamp(1500, LONGEST),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page() -> (Doc, [Id; 3]) {
        let mut d = Doc::new();
        let at = d.add_page("Film");
        let body = d.pages()[at].body;
        d.read_nodes("<div data-kalka-name=A></div><div data-kalka-name=B></div><div data-kalka-name=C></div>", body);
        d.start_history();
        let ids: Vec<Id> = d.layers(body).collect();
        (d, [ids[0], ids[1], ids[2]])
    }
    fn scene(frame: Id, long: u32, how: How) -> Scene {
        Scene { frame, long, into: Into { how, long: 500, pace: Pace::Even, ..Into::default() } }
    }

    #[test]
    fn a_film_is_kept_in_its_page() {
        let (mut d, [a, b, c]) = page();
        let mut s = Scenes { all: vec![scene(b, 2000, How::Cut), scene(a, 1500, How::Push), scene(c, 1000, How::Cut)], sounds: vec![] };
        s.sounds.push(Sound { file: "assets/sounds/song.mp3".into(), name: "Song \"1\"".into(), line: 0, at: 250, from: 1000, long: 3000, loud: 0.8, rise: 400, fall: 1000 });
        s.write(&mut d, 0);
        assert_eq!(Scenes::read(&d, 0), s);
        // A frame that is no longer there leaves the film, and the others close up.
        d.begin("Delete");
        d.remove(a);
        d.commit();
        let left = Scenes::read(&d, 0);
        assert_eq!((left.all.len(), left.start(1), left.ends()), (2, 2000, 3000));
        d.undo();
        assert_eq!(Scenes::read(&d, 0), s);
        Scenes::default().write(&mut d, 0);
        assert_eq!(Scenes::read(&d, 0), Scenes::default())
    }

    #[test]
    fn a_strangers_film_does_no_harm() {
        let (mut d, [a, ..]) = page();
        let body = d.pages()[0].body;
        let id = crate::links::id_of(&mut d, a);
        for s in ["[]", "{", r#"{"scenes":3,"sounds":{}}"#, r#"{"scenes":[3,{"frame":"none"}],"sounds":[{"ms":1e99}]}"#] {
            d.set_attr(body, attr(), s);
            assert_eq!(Scenes::read(&d, 0), Scenes::default(), "{s}")
        }
        d.set_attr(body, attr(), &format!(r#"{{"scenes":[{{"frame":"{id}","ms":-5,"into":1e12}},{{"frame":"{id}"}}],"sounds":[{{"file":"x","ms":1e12,"at":-1,"volume":900}}]}}"#));
        let s = Scenes::read(&d, 0);
        assert_eq!((s.all.len(), s.all[0].long, s.all[0].into.long), (1, SHORTEST, SLOWEST));
        assert_eq!((s.sounds[0].long, s.sounds[0].at, s.sounds[0].loud), (FAR, 0, 2.0))
    }

    #[test]
    fn sounds_make_room_for_one_another() {
        let one = |line, at, long| Sound { file: "a".into(), name: "a".into(), line, at, from: 100, long, loud: 1.0, rise: 100, fall: 200 };
        let mut s = Scenes { all: vec![], sounds: vec![one(0, 0, 1000), one(0, 900, 500), one(3, 0, 2000)] };
        s.settle(1);
        assert_eq!((s.sounds[1].line, s.lines()), (1, 4));
        s.close_up();
        assert_eq!(s.sounds.iter().map(|s| s.line).collect::<Vec<_>>(), [0, 1, 2]);
        assert!(!s.split(0, 1000) && s.split(0, 400));
        let (a, b) = (&s.sounds[0], &s.sounds[1]);
        assert_eq!((a.long, a.rise, a.fall, b.at, b.from, b.long, b.rise, b.fall), (400, 100, 0, 400, 500, 600, 0, 200));
        // Its end is that of the film when it is longer.
        assert_eq!([b.loud_at(399.0, 800), b.loud_at(500.0, 800), b.loud_at(700.0, 800), b.loud_at(800.0, 800)], [0.0, 1.0, 0.5, 0.0])
    }

    #[test]
    fn a_moment_is_in_a_scene_and_on_the_way_to_it() {
        let (_, [a, b, _]) = page();
        let s = Scenes { all: vec![scene(a, 1000, How::Fade), scene(b, 2000, How::Fade)], sounds: vec![] };
        assert_eq!(s.at(0.0), Some(Moment { scene: 0, ms: 0.0, into: None }), "nothing comes before the first");
        let half = s.at(1250.0).unwrap();
        assert_eq!(half, Moment { scene: 1, ms: 250.0, into: Some(0.5) });
        assert_eq!(s.at(1500.0).map(|m| m.into), Some(None));
        assert_eq!(s.at(9000.0), Some(Moment { scene: 1, ms: 2000.0, into: None }));
        assert_eq!(Scenes::default().at(0.0), None)
    }

    #[test]
    fn a_sound_comes_and_leaves() {
        let s = Sound { file: "a".into(), name: String::new(), line: 0, at: 1000, from: 0, long: 2000, loud: 0.5, rise: 500, fall: 1000 };
        assert_eq!([500.0, 1250.0, 1500.0, 2500.0, 3000.0].map(|t| s.loud_at(t, FAR)), [0.0, 0.25, 0.5, 0.25, 0.0])
    }
}
