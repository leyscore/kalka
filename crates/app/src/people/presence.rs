// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The others who have the document open: where they point and what they selected on the canvas, their
//! faces in the top bar, and the view that follows one of them.
use super::msg;
use super::room::Room;
use crate::shell::Pop;
use crate::{Kalka, Tab, person, t, words::say};
use kalka_canvas::Camera;
use kalka_doc::Doc;
use kalka_room::wire::Peer;
use kalka_room::{Kid, Mirror};
use kalka_ui::theme::*;
use kalka_ui::{Align, Enter, Float, Icon, Painter, Rect, Ui, bx, txt};
use serde_json::{Value, json};
use kalka_here::Instant;
use std::time::Duration;

/// Where the person is goes to the others this often, while it changes.
const PACE: Duration = Duration::from_millis(45);
/// How soon a pointer is where the last word said it is, in seconds: a little more than the pace of the
/// others, so that it never stops on its way.
const GLIDE: f64 = 0.07;
/// The view that follows someone turns more softly than a pointer.
const TURN: f64 = 0.14;
/// Nearer than that, in points on screen, is there.
const THERE: f32 = 0.5;
/// Layers told as selected, at most: nobody looks at more outlines.
const MOST: usize = 50;
/// Faces side by side in the top bar.
const FACES: usize = 3;

/// What someone says of themselves.
#[derive(Clone, PartialEq, Debug)]
pub struct Face {
    pub name: String,
    pub color: u32,
    pub seed: String,
    pub page: String,
    /// Where they point, on the canvas.
    pub at: Option<(f32, f32)>,
    /// The part of the canvas before them, and how big.
    pub sight: Rect,
    pub zoom: f32,
    pub picked: Vec<Kid>,
    /// Whose view theirs follows.
    pub after: Peer,
}

/// Someone else's window in the room.
pub struct Other {
    pub peer: Peer,
    /// `None` until they said who they are.
    pub face: Option<Face>,
    /// Where their pointer is drawn, on its way to where they are.
    shown: Option<(f32, f32)>,
}

/// What a room keeps of all this.
#[derive(Default)]
pub struct Presence {
    pub others: Vec<Other>,
    /// What was last said of this person. Empty: it is to be said again.
    told: Vec<u8>,
    at: Option<Instant>,
    /// Whose view this one follows, and where it was led last.
    after: Option<(Peer, Camera)>,
    /// The time of the frame before.
    then: f64,
}

fn write(f: &Face) -> Vec<u8> {
    // Whole tenths of a pixel are enough, and half as long.
    let n = |v: f32| (f64::from(v) * 10.0).round() / 10.0;
    let s = f.sight;
    json!({
        "name": f.name, "color": f.color, "seed": f.seed, "page": f.page, "picked": f.picked, "after": f.after,
        "at": f.at.map(|p| [n(p.0), n(p.1)]), "sight": [n(s.x), n(s.y), n(s.w), n(s.h)], "zoom": f.zoom,
    })
    .to_string()
    .into_bytes()
}
/// Anyone in the room can send anything: `None` when it makes no sense.
fn read(b: &[u8]) -> Option<Face> {
    let v: Value = serde_json::from_slice(b).ok()?;
    let text = |k: &str, most: usize| v[k].as_str().map(|s| s.trim().chars().filter(|c| !c.is_control()).take(most).collect::<String>());
    let numbers = |v: &Value| -> Option<Vec<f32>> { v.as_array()?.iter().map(|n| n.as_f64().map(|n| n as f32).filter(|n| n.abs() < 1e9)).collect() };
    let sight = numbers(&v["sight"]).filter(|s| s.len() == 4 && s[2] >= 1.0 && s[3] >= 1.0)?;
    Some(Face {
        name: text("name", 60).filter(|n| !n.is_empty())?,
        color: v["color"].as_u64()? as u32 % 8,
        seed: text("seed", 60)?,
        page: text("page", 200)?,
        at: numbers(&v["at"]).filter(|p| p.len() == 2).map(|p| (p[0], p[1])),
        sight: Rect::new(sight[0], sight[1], sight[2], sight[3]),
        zoom: (v["zoom"].as_f64()? as f32).clamp(Camera::MIN, Camera::MAX),
        picked: v["picked"].as_array()?.iter().filter_map(Value::as_u64).take(MOST).collect(),
        after: text("after", 60).unwrap_or_default(),
    })
}

impl Presence {
    pub fn here(&mut self, others: Vec<Peer>) {
        self.others = others.into_iter().map(|peer| Other { peer, face: None, shown: None }).collect();
        self.told.clear()
    }
    pub fn came(&mut self, peer: Peer) {
        self.others.push(Other { peer, face: None, shown: None });
        // They do not know who is here.
        self.told.clear()
    }
    pub fn left(&mut self, peer: &Peer) {
        self.others.retain(|o| o.peer != *peer)
    }
    pub fn heard(&mut self, peer: &Peer, b: &[u8]) {
        if let (Some(o), Some(f)) = (self.others.iter_mut().find(|o| o.peer == *peer), read(b)) {
            // On another page, or back on the canvas: it does not cross what is between.
            if o.face.as_ref().is_none_or(|was| was.page != f.page || was.at.is_none()) {
                o.shown = f.at
            }
            o.face = Some(f)
        }
    }
    fn known(&self) -> impl Iterator<Item = (&Other, &Face)> {
        self.others.iter().filter_map(|o| Some((o, o.face.as_ref()?)))
    }
    fn face_of(&self, peer: &str) -> Option<&Face> {
        self.known().find(|(o, _)| o.peer == peer).map(|(_, f)| f)
    }
    pub fn following(&self) -> Option<(&Peer, &Face)> {
        let peer = &self.after.as_ref()?.0;
        Some((peer, self.face_of(peer)?))
    }
    /// Someone follows someone who follows this person: two views would push each other for ever.
    fn is_circle<'a>(&'a self, me: &str, mut to: &'a str) -> bool {
        for _ in 0..=self.others.len() {
            match self.face_of(to) {
                _ if to == me => return true,
                Some(f) if !f.after.is_empty() => to = &f.after,
                _ => return false,
            }
        }
        true
    }
    /// What to say of this person now, or how long to wait before.
    pub(super) fn news(&mut self, face: impl FnOnce(Peer) -> Face) -> Result<Option<Vec<u8>>, Duration> {
        if self.others.is_empty() {
            return Ok(None);
        }
        let now = write(&face(self.after.as_ref().map(|a| a.0.clone()).unwrap_or_default()));
        if now == self.told {
            return Ok(None);
        }
        let left = self.at.map_or(Duration::ZERO, |a| PACE.saturating_sub(a.elapsed()));
        if !left.is_zero() {
            return Err(left);
        }
        (self.told, self.at) = (now.clone(), Some(Instant::now()));
        Ok(Some(now))
    }
}

/// Where this person is in a document. `at` is their pointer over the canvas, in the view.
pub(super) fn face(who: &(String, u32, String), e: &kalka_edit::Editor, m: &Mirror, at: Option<(f32, f32)>, after: Peer) -> Face {
    let d: &Doc = &e.doc;
    Face {
        name: who.0.clone(),
        color: who.1,
        seed: who.2.clone(),
        page: d.pages()[e.page].id.clone(),
        at: at.map(|(x, y)| e.camera.to_canvas(x, y)),
        sight: e.camera.sight(e.view.0.max(1.0), e.view.1.max(1.0)),
        zoom: e.camera.zoom,
        picked: e.picked().iter().take(MOST).filter_map(|l| m.kid_of(d, *l)).collect(),
        after,
    }
}

/// The view that shows what is before someone, in the middle of a view of this size.
fn camera_for(f: &Face, (w, h): (f32, f32)) -> Camera {
    // As big as for them, or smaller when this window shows less.
    let zoom = f.zoom.min(w / f.sight.w).min(h / f.sight.h).clamp(Camera::MIN, Camera::MAX);
    Camera { x: f.sight.x + f.sight.w / 2.0 - w / 2.0 / zoom, y: f.sight.y + f.sight.h / 2.0 - h / 2.0 / zoom, zoom }
}
/// A part of the way from one view to another: the middle of the view goes straight there.
fn between(from: Camera, to: Camera, (w, h): (f32, f32), part: f32) -> Camera {
    let middle = |c: Camera| (c.x + w / 2.0 / c.zoom, c.y + h / 2.0 / c.zoom);
    let ((ax, ay), (bx, by)) = (middle(from), middle(to));
    let zoom = from.zoom * (to.zoom / from.zoom).powf(part);
    if (bx - ax).hypot(by - ay) * zoom < THERE && (to.zoom / from.zoom - 1.0).abs() < 0.002 {
        return to;
    }
    Camera { x: ax + (bx - ax) * part - w / 2.0 / zoom, y: ay + (by - ay) * part - h / 2.0 / zoom, zoom }
}

/// Moves the pointers of the others, and the view that follows one of them, for the frame at `now`. `true`
/// while something is on its way.
pub(super) fn glide(tab: &mut Tab, now: f64) -> bool {
    let Tab { room: Some(r), edit, placed, .. } = tab else { return false };
    let Room { presence: s, me, .. } = r;
    let past = (now - s.then).clamp(0.0, 0.1);
    s.then = now;
    let part = |time: f64| 1.0 - (-past / time).exp() as f32;
    let page = &edit.doc.pages()[edit.page].id;
    let mut moves = false;
    for o in &mut s.others {
        let Some(f) = &o.face else { continue };
        o.shown = match (o.shown, f.at) {
            (Some(a), Some(b)) if f.page == *page && (a.0 - b.0).hypot(a.1 - b.1) * edit.camera.zoom >= THERE => {
                moves = true;
                let k = part(GLIDE);
                Some((a.0 + (b.0 - a.0) * k, a.1 + (b.1 - a.1) * k))
            }
            _ => f.at,
        }
    }
    let Some((peer, led)) = s.after.clone() else { return moves };
    let Some(f) = s.face_of(&peer).cloned() else {
        // They left. One who only lost the line comes back under another name.
        s.after = None;
        return moves;
    };
    // The person takes the view back by moving it.
    if edit.camera != led || s.is_circle(me, &peer) {
        s.after = None;
        return moves;
    }
    // The page may not have come yet.
    let Some(p) = edit.doc.pages().iter().position(|p| p.id == f.page) else { return moves };
    let to = camera_for(&f, edit.view);
    let next = if p != edit.page {
        edit.go_to_page(p);
        to
    } else {
        between(led, to, edit.view, part(TURN))
    };
    edit.camera = next;
    // It is not to be shown whole any more.
    *placed = Some(Camera { zoom: 0.0, ..next });
    s.after = Some((peer, next));
    moves || next != to
}

impl Kalka {
    fn presence(&self) -> Option<&Presence> {
        self.tabs.get(self.tab)?.room.as_ref().map(|r| &r.presence).filter(|p| !p.others.is_empty())
    }
    /// The view goes where someone's goes, or no longer when it did.
    pub(super) fn follow_peer(&mut self, peer: Peer) {
        let t = self.now_mut();
        let (camera, Some(r)) = (t.edit.camera, &mut t.room) else { return };
        let s = &mut r.presence;
        s.after = if s.after.as_ref().is_some_and(|a| a.0 == peer) { None } else { Some((peer, camera)) }
    }
    pub(super) fn stop_following(&mut self) -> bool {
        self.tabs.get_mut(self.tab).and_then(|t| t.room.as_mut()?.presence.after.take()).is_some()
    }
}

fn ink(color: u32) -> kalka_ui::Ink {
    person::color(color)
}

/// Over the design: what the others selected, then their pointers. `r` is the view.
pub(super) fn paint(k: &Kalka, p: &mut Painter, r: Rect) {
    let t = k.now();
    let (Some(s), Some(c), Some(m)) = (k.presence(), &t.canvas, t.room.as_ref().and_then(Room::mirror)) else { return };
    let e = &t.edit;
    let page = &e.doc.pages()[e.page].id;
    // The rulers stay the person's own.
    let bar = if k.has_rulers() { crate::stage::RULER } else { 0.0 };
    let r = Rect::new(r.x + bar, r.y + bar, r.w - bar, r.h - bar);
    let at = (r.x - bar, r.y - bar);
    p.scene.push_clip(r);
    let here = || s.known().filter(|(_, f)| f.page == *page);
    for (_, f) in here() {
        for l in f.picked.iter().filter_map(|k| m.id_of(*k)) {
            if let Some(b) = c.rect_of(&e.doc, l).map(|b| e.camera.rect_to_view(b).moved(at.0, at.1)).filter(|b| b.touches(&r)) {
                p.outline(b.grown(1.0), 1.5, ink(f.color))
            }
        }
    }
    for (o, f) in here().filter(|_| k.own.prefs.others_on_canvas) {
        let Some((x, y)) = o.shown.map(|(x, y)| e.camera.to_view(x, y)) else { continue };
        let (x, y) = (x + at.0, y + at.1);
        if r.holds(x, y) {
            crate::agent::seen::pointer(p, x, y, &f.name, person::readable(ink(f.color)), "")
        }
    }
    p.scene.pop_clip();
    if let Some((_, f)) = s.following() {
        p.outline(Rect::new(at.0, at.1, r.w + bar, r.h + bar).grown(-2.0), 2.0, person::readable(ink(f.color)))
    }
}

/// Whose view this is, until it stops.
pub(super) fn view(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, spot: Rect) {
    let Some((peer, f)) = k.presence().and_then(Presence::following) else { return };
    let words = say("Following {0}", &[&f.name]);
    let look = txt(12.0).medium().color(kalka_ui::Ink::WHITE);
    let sight = k.now().panes.sight(spot);
    ui.row("following", bx().size(sight.w, 0.0).align(Align::Start).float(Float::At(sight.x - spot.x, sight.y - spot.y + 12.0)), |ui| {
        ui.row("middle", bx().fill_w().center(), |ui| {
            ui.row("bar", bx().h(30.0).mid().gap(8.0).pads(12.0, 0.0, 5.0, 0.0).round(8.0).bg(person::readable(ink(f.color))).shadow(3.0, 12.0, 0.25), |ui| {
                ui.text(words, look);
                ui.row("stop", bx().h(20.0).mid().pad_xy(7.0, 0.0).round(5.0).bg(kalka_ui::Ink::WHITE.fade(0.18)).hover(kalka_ui::Ink::WHITE.fade(0.3)), |ui| {
                    ui.text(t("Stop"), look);
                })
                .on_click(msg(super::Msg::Follow(peer.clone())));
            });
        });
    });
}

/// In the top bar, before the person's own: the others, one over another, and the way to all of them.
pub(crate) fn faces(k: &Kalka, ui: &mut Ui<'_, crate::Msg>) {
    ui.about(k.tab, |ui| here(k, ui))
}
fn here(k: &Kalka, ui: &mut Ui<'_, crate::Msg>) {
    let Some(r) = k.tabs.get(k.tab).and_then(|t| t.room.as_ref()).filter(|r| r.is_live()) else { return };
    if !r.online {
        ui.row("away", bx().size(28.0, 28.0).center(), |ui| {
            ui.icon(Icon::WifiOff, 16.0, INK_MUTED);
        })
        .tip(t("The server doesn’t answer. Your changes stay here and go there once it does."), "");
        ui.space(4.0);
        return;
    }
    let all: Vec<(&Peer, &Face)> = r.presence.known().map(|(o, f)| (&o.peer, f)).collect();
    if all.is_empty() {
        return;
    }
    let after = r.presence.following().map(|f| f.0);
    let open = k.pop == Some(Pop::People);
    let shown = all.len().min(FACES);
    // One more than there is room for is not worth a number.
    let shown = if all.len() == FACES + 1 { FACES + 1 } else { shown };
    let more = all.len() - shown;
    const STEP: f32 = 26.0;
    let wide = 28.0 + STEP * (shown + usize::from(more > 0) - 1) as f32;
    ui.stack("others", bx().size(wide, 28.0), |ui| {
        for (i, (peer, f)) in all.iter().take(shown).enumerate() {
            let ring = if after == Some(*peer) { ink(f.color) } else { GROUND };
            ui.row(("face", *peer), bx().size(28.0, 28.0).center().round(14.0).bg(ring).float(Float::At(i as f32 * STEP, 0.0)).enter(Enter::Pop).settles(), |ui| {
                ui.row("on", bx().size(24.0, 24.0).center().round(12.0).bg(GROUND), |ui| person::face(ui, &f.seed, ink(f.color), 22.0));
            })
            .on_click(msg(super::Msg::Follow((*peer).clone())))
            .tip(say(if after == Some(*peer) { "Stop following {0}" } else { "Follow {0}" }, &[&f.name]), "");
        }
        if more > 0 {
            ui.row("more", bx().size(28.0, 28.0).center().round(14.0).bg(GROUND).float(Float::At(shown as f32 * STEP, 0.0)), |ui| {
                ui.row("on", bx().size(24.0, 24.0).center().round(12.0).bg(PILL).hover(FIELD_HOVER), |ui| {
                    ui.text(format!("+{more}"), txt(10.0).semibold().color(INK));
                });
                if open {
                    ui.popover("list", Float::UnderRight(6.0), bx().w(240.0).max_h(ui.window().1 * 0.7).pad(5.0), crate::Msg::Pop(None), |ui| list(ui, &all, after));
                }
            })
            .on_click(crate::Msg::Pop(Some(Pop::People)))
            .tip(t("Everyone here"), "");
        }
    });
    ui.space(4.0)
}
fn list(ui: &mut Ui<'_, crate::Msg>, all: &[(&Peer, &Face)], after: Option<&Peer>) {
    for (i, (peer, f)) in all.iter().enumerate() {
        ui.row(("one", i), bx().fill_w().h(32.0).mid().gap(8.0).pad_xy(8.0, 0.0).round(6.0).hover(MENU_HOVER), |ui| {
            person::face(ui, &f.seed, ink(f.color), 22.0);
            ui.text(f.name.clone(), txt(13.0));
            if after == Some(*peer) {
                ui.row("gap", bx().fill_w(), |_| {});
                ui.icon(Icon::Eye, 14.0, INK_MUTED);
            }
        })
        .on_click(msg(super::Msg::Follow((*peer).clone())));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn someone(after: &str) -> Face {
        let sight = Rect::new(100.0, -50.0, 800.0, 400.0);
        Face { name: "Bob".into(), color: 3, seed: "b".into(), page: "p1".into(), at: Some((12.3, -4.5)), sight, zoom: 2.0, picked: vec![(7 << 32) + 1], after: after.into() }
    }
    #[test]
    fn a_face_is_read_as_it_was_said_and_nonsense_is_not() {
        let f = someone("x");
        assert_eq!(read(&write(&f)), Some(f.clone()));
        assert_eq!(read(b"{}"), None);
        assert_eq!(read(b"\xff"), None);
        for bad in [("name", json!("  ")), ("sight", json!([0, 0, 0, 5])), ("sight", json!([1e300, 0, 5, 5])), ("zoom", json!("a"))] {
            let mut v: Value = serde_json::from_slice(&write(&f)).unwrap();
            v[bad.0] = bad.1;
            assert_eq!(read(v.to_string().as_bytes()), None)
        }
    }
    #[test]
    fn who_is_followed_in_a_circle_is_not() {
        let mut s = Presence::default();
        s.here(vec!["b".into(), "c".into()]);
        s.heard(&"b".into(), &write(&someone("c")));
        s.heard(&"c".into(), &write(&someone("")));
        assert!(!s.is_circle("me", "b"));
        s.heard(&"c".into(), &write(&someone("me")));
        assert!(s.is_circle("me", "b"));
        // The others go round without this person.
        s.heard(&"c".into(), &write(&someone("b")));
        assert!(s.is_circle("me", "b"))
    }
    #[test]
    fn the_view_shows_all_that_is_before_whom_it_follows() {
        let f = someone("");
        for view in [(1600.0, 800.0), (500.0, 900.0), (3000.0, 2000.0)] {
            let c = camera_for(&f, view);
            let s = c.sight(view.0, view.1);
            assert!(s.x <= 100.01 && s.y <= -49.99 && s.right() >= 899.99 && s.bottom() >= 349.99, "{s:?}");
            assert!(c.zoom <= 2.0);
            let mut on = Camera::default();
            for _ in 0..200 {
                on = between(on, c, view, 0.2)
            }
            assert_eq!(on, c)
        }
    }
}
