// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a phone sees of the frames: each drawing has a name that changes when it does, and is drawn when it is
//! asked for, away from the window. Where the layers of a document that is not on screen are is measured there too.
use super::super::chat::Chat;
use super::{Reply, gone};
use crate::{Kalka, Tab};
use base64::Engine;
use kalka_agent::Desk;
use kalka_canvas::{STACK, Shot};
use kalka_doc::{Id, px};
use kalka_ui::Rect;
use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::mpsc::{Receiver, Sender, TryRecvError};
use kalka_here::Instant;
use std::time::Duration;

/// While an agent draws, a frame gets a new name no more often than this.
const OFTEN: Duration = Duration::from_millis(900);
/// Drawings of a frame that can still be asked for once it changed.
const KEPT: usize = 3;
/// As tall as a drawing gets, in pixels: a longer page is drawn smaller, whole.
const TALL: f32 = 8000.0;

#[derive(Default)]
pub(super) struct State {
    all: HashMap<(u64, Id), Face>,
    /// The sum of the stylesheets of each document, at this revision.
    sheets: HashMap<u64, (u64, u64)>,
    /// Something changed again too soon to get a new name.
    pub is_late: bool,
}
struct Face {
    /// The frame and the stylesheets, when it was named.
    of: (u32, u64),
    at: Instant,
    /// The last one is how it is now.
    shots: Vec<(String, Shot)>,
    /// Where its layers are, from its corner, for the drawing of this name.
    layers: HashMap<Id, Rect>,
    measured: String,
    coming: Option<Receiver<HashMap<Id, Rect>>>,
}

/// The frames of the page a document is at.
pub(super) fn boards(t: &Tab) -> Vec<Id> {
    let d = &t.edit.doc;
    d.layers(t.edit.body()).filter(|b| d.is_artboard(*b)).collect()
}
/// Tells two files apart without reading all of them.
pub(super) fn sum(b: &[u8]) -> u64 {
    let mut h = DefaultHasher::new();
    b.len().hash(&mut h);
    b.iter().step_by((b.len() / 512).max(1)).for_each(|x| x.hash(&mut h));
    h.finish()
}
/// So many pixels, four numbers each, none of them clear.
pub(crate) fn jpeg(w: u32, h: u32, px: &[u8]) -> Option<Vec<u8>> {
    let rgb: Vec<u8> = px.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
    let mut out = vec![];
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 84).encode(&rgb, w, h, image::ExtendedColorType::Rgb8).ok()?;
    Some(out)
}

impl State {
    pub fn tend(&mut self) {
        self.is_late = false;
        for f in self.all.values_mut() {
            match f.coming.as_ref().map(|c| c.try_recv()) {
                Some(Ok(l)) => (f.layers, f.coming) = (l, None),
                Some(Err(TryRecvError::Disconnected)) => f.coming = None,
                _ => {}
            }
        }
    }
    /// The name of how a frame looks now.
    pub fn name(&mut self, t: &Tab, b: Id) -> String {
        let d = &t.edit.doc;
        let sheets = self.sheets.entry(t.key).or_insert((u64::MAX, 0));
        if sheets.0 != d.rev() {
            let mut h = DefaultHasher::new();
            d.shown_sheets().iter().for_each(|s| s.css.hash(&mut h));
            *sheets = (d.rev(), h.finish())
        }
        let of = (d.node(b).rev(), sheets.1);
        if let Some(f) = self.all.get(&(t.key, b)) {
            let now = &f.shots[f.shots.len() - 1].0;
            if f.of == of {
                return now.clone();
            }
            if f.at.elapsed() < OFTEN {
                self.is_late = true;
                return now.clone();
            }
        }
        let shot = Shot::at(d, b, Desk::load(t));
        let name = format!("b{:x}-{b:x}-{:x}", t.key, shot.sum());
        let f = self.all.entry((t.key, b)).or_insert_with(|| Face { of, at: Instant::now(), shots: vec![], layers: HashMap::new(), measured: String::new(), coming: None });
        (f.of, f.at) = (of, Instant::now());
        f.shots.retain(|s| s.0 != name);
        f.shots.push((name.clone(), shot));
        if f.shots.len() > KEPT {
            f.shots.remove(0);
        }
        name
    }
    /// Asks where the layers of a frame are, unless the canvas says it.
    pub fn measure(&mut self, k: &Kalka, t: &Tab, b: Id) {
        let Some(f) = self.all.get_mut(&(t.key, b)).filter(|f| f.coming.is_none()) else { return };
        let (name, shot) = &f.shots[f.shots.len() - 1];
        if *name == f.measured || is_live(k, t) {
            return;
        }
        let shot = shot.clone();
        f.measured.clone_from(name);
        f.coming = k.apart_deep(move || {
            let mut all = HashMap::new();
            for s in shot.open().seen().into_iter().filter(|s| !s.words) {
                all.entry(s.id).or_insert(s.rect);
            }
            all
        })
    }
    /// Where a layer is on the canvas.
    pub fn rect(&self, t: &Tab, id: Id) -> Option<Rect> {
        let d = &t.edit.doc;
        if let Some(r) = t.canvas.as_ref().and_then(|c| c.rect_of(d, id)) {
            return Some(r);
        }
        let b = d.artboard_of(id).filter(|_| d.has(id))?;
        let (x, y) = d.place(b);
        if let Some(l) = self.all.get(&(t.key, b)).map(|f| &f.layers)
            && let (Some(top), Some(r)) = (l.get(&b), l.get(&id))
        {
            return Some(Rect::new(x + r.x - top.x, y + r.y - top.y, r.w, r.h));
        }
        // Until it is measured, what it asks to be.
        let of = |n| px(&d.look(b, n));
        (id == b).then(|| Rect::new(x, y, of("width").unwrap_or(1440.0), of("height").unwrap_or(900.0)))
    }
    fn shot(&self, name: &str) -> Option<Shot> {
        self.all.values().flat_map(|f| &f.shots).find(|s| s.0 == name).map(|s| s.1.clone())
    }
    /// What is gone with its document.
    pub fn leave(&mut self, k: &Kalka) {
        let is_open = |key: &u64| k.tabs.iter().any(|t| t.key == *key);
        self.all.retain(|(key, b), _| k.tabs.iter().find(|t| t.key == *key).is_some_and(|t| t.edit.doc.has(*b)));
        self.sheets.retain(|key, _| is_open(key))
    }
}
/// The canvas of the document on screen knows where everything is.
fn is_live(k: &Kalka, t: &Tab) -> bool {
    t.canvas.is_some() && !k.is_home() && !k.settings.is_open() && k.tabs.get(k.tab).is_some_and(|x| x.key == t.key)
}

/// A picture that went with a message, or one of what an answer changed: `p` or `c`, the conversation, the answer,
/// which one, and what it looks like.
fn kept(k: &Kalka, name: &str) -> Option<Vec<u8>> {
    let (kind, rest) = (name.get(..1)?, name.get(1..)?);
    let all: Vec<&str> = rest.split('-').collect();
    let number: u64 = all.first()?.parse().ok()?;
    let c: &Chat = k.agents.chats.iter().find(|c| c.number == number)?;
    let turn: usize = all.get(1)?.parse().ok()?;
    let file = match (kind, &all[2..]) {
        ("p", [n, _]) => &c.turns.get(turn)?.pictures.get(n.parse::<usize>().ok()?)?.bytes,
        ("c", [board, n, _]) => {
            let board: Id = board.parse().ok()?;
            c.changes.told(turn).find(|x| x.board == board)?.files.get(n.parse::<usize>().ok()?)?
        }
        _ => return None,
    };
    (!file.is_empty() && all.last().is_some_and(|s| *s == format!("{:x}", sum(file)))).then(|| file.clone())
}
fn file(kind: &str, b: &[u8]) -> Reply {
    let headers = vec![("content-type".into(), kind.into()), ("cache-control".into(), "private, max-age=31536000, immutable".into())];
    Reply { status: 200, headers, body: base64::engine::general_purpose::STANDARD.encode(b), coded: true }
}
/// Sends a picture as wide as it is asked for.
pub(super) fn send(k: &Kalka, s: &super::State, name: &str, wide: u32, to: Sender<Reply>) {
    if let Some(shot) = s.pictures.shot(name) {
        let draw = move || {
            let r = drawn(shot, wide).map_or_else(gone, |b| file("image/jpeg", &b));
            let _ = to.send(r);
        };
        let _ = kalka_here::thread::Builder::new().name("phone".into()).stack_size(STACK).spawn(draw);
        return;
    }
    let r = kept(k, name).and_then(|b| Some(file(super::kind_of(&b)?, &b)));
    let _ = to.send(r.unwrap_or_else(gone));
}
fn drawn(s: Shot, wide: u32) -> Option<Vec<u8>> {
    let eyes = s.open();
    let r = eyes.seen().into_iter().find(|s| !s.words)?.rect;
    if r.w < 1.0 || r.h < 1.0 {
        return None;
    }
    let (w, h, px) = eyes.picture(r, (wide as f32 / r.w).min(TALL / r.h));
    jpeg(w, h, &px)
}
