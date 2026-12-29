// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Small pictures of components, drawn by a thread of their own when a list shows them.
use super::books::Books;
use crate::Tab;
use kalka_canvas::{Load, STACK, Shot, Wake};
use kalka_doc::Id;
use kalka_gfx::Gpu;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Picture, Rect, Ui, bx};
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, TryRecvError, channel};

/// The longest side, in pixels.
const SIDE: f32 = 224.0;
/// As many are kept.
const MOST: usize = 240;
/// Behind a picture that the colour of the lists would swallow, in the dark theme and in the light one.
const PLATE: Ink = Ink::new(0xe9e9e7, 0x2a2a2c);
/// A document that changes all the time does not have them drawn all the time.
const REST: f64 = 0.4;

struct One {
    /// Of the document when it was last looked at.
    rev: u64,
    sum: u64,
    picture: Option<Picture>,
    /// It cannot be read on a dark ground, on a light one.
    lost: (bool, bool),
    /// How large it is on a canvas.
    size: Option<(f32, f32)>,
    /// When a list showed it last.
    seen: u64,
}
/// A layer of a book, or of the document on screen for the book 0.
type Of = (u64, Id);
struct Drawn {
    of: Of,
    picture: Option<(u32, u32, Vec<u8>)>,
    size: Option<(f32, f32)>,
}

#[derive(Default)]
pub struct Previews {
    of: u64,
    all: HashMap<Of, One>,
    /// Shown since the last frame.
    wanted: RefCell<Vec<Of>>,
    work: Option<Receiver<Drawn>>,
    turn: u64,
    last: Option<kalka_here::Instant>,
}

impl Previews {
    /// A component as small as `side`, in a box as large; its icon until it is drawn.
    pub fn show<M: Clone + 'static>(&self, ui: &mut Ui<'_, M>, book: u64, id: Id, side: f32) {
        self.wanted.borrow_mut().push((book, id));
        let one = self.all.get(&(book, id)).and_then(|o| Some((o.picture?, if ui.is_light() { o.lost.1 } else { o.lost.0 })));
        let Some((p, plate)) = one else {
            ui.row("preview", bx().size(side, side).center(), |ui| {
                ui.icon(Icon::Diamond, (side / 3.0).clamp(12.0, 20.0), INK_FAINT);
            });
            return;
        };
        ui.paint("preview", bx().size(side, side), move |c, r| {
            let room = if plate { 0.86 } else { 1.0 };
            if plate {
                c.round(r, (r.w * 0.06).clamp(3.0, 8.0), PLATE)
            }
            let k = (r.w / p.w as f32).min(r.h / p.h as f32) * room;
            let (w, h) = (p.w as f32 * k, p.h as f32 * k);
            c.scene.image(Rect::new(r.x + (r.w - w) / 2.0, r.y + (r.h - h) / 2.0, w, h), p, 2.0, 1.0)
        });
    }

    /// How large a component is, once it is drawn.
    pub fn size(&self, book: u64, id: Id) -> Option<(f32, f32)> {
        self.all.get(&(book, id))?.size
    }

    /// Asks for those shown that changed, and gives the card those that are drawn. Says when to look again.
    pub fn follow(&mut self, tab: &Tab, books: &Books, gpu: &mut Gpu, wake: &Wake) -> Option<f32> {
        if self.of != tab.care.id {
            for (_, o) in self.all.extract_if(|of, _| of.0 == 0) {
                if let Some(p) = o.picture {
                    gpu.free(p)
                }
            }
            (self.work, self.of) = (None, tab.care.id)
        }
        let mut over = false;
        let mut came = vec![];
        while let Some(w) = &self.work {
            match w.try_recv() {
                Ok(d) => came.push(d),
                Err(e) => {
                    // It also ends when a picture broke it.
                    over = e == TryRecvError::Disconnected;
                    break;
                }
            }
        }
        if over {
            self.work = None
        }
        for x in came {
            let Some(o) = self.all.get_mut(&x.of) else { continue };
            if let Some(p) = o.picture.take() {
                gpu.free(p)
            }
            o.size = x.size;
            o.lost = x.picture.as_ref().map_or((false, false), |p| lost(&p.2));
            o.picture = x.picture.and_then(|(w, h, px)| gpu.add(w, h, &px))
        }
        let wanted = std::mem::take(self.wanted.get_mut());
        if wanted.is_empty() {
            return None;
        }
        self.turn += 1;
        let doc = |book: u64| if book == 0 { Some(&tab.edit.doc) } else { books.get(book).map(|b| &b.version.doc) };
        let rev = |book: u64| doc(book).map_or(0, |d| d.rev());
        for id in &wanted {
            if let Some(o) = self.all.get_mut(id) {
                o.seen = self.turn
            }
        }
        let old: Vec<Of> = wanted.into_iter().filter(|i| self.all.get(i).is_none_or(|o| o.rev != rev(i.0))).collect();
        if old.is_empty() {
            return None;
        }
        if self.work.is_some() {
            // The thread wakes the window when it is done.
            return None;
        }
        let rests = self.last.map_or(REST, |l| l.elapsed().as_secs_f64());
        if old.iter().all(|i| self.all.contains_key(i)) && rests < REST {
            return Some((REST - rests) as f32 + 0.01);
        }
        self.last = Some(kalka_here::Instant::now());
        let mut todo: Vec<(Shot, Vec<(Of, Option<Id>)>)> = vec![];
        // The looks of a site are written in its page: what is of it is only seen there.
        let page = tab.site.as_ref().and_then(|_| {
            let (d, files) = (&tab.edit.doc, tab.files.clone());
            let shot = Shot::at(d, d.layers(tab.edit.body()).next()?, Arc::new(move |f| files.data(f)));
            Some((shot.sum(), shot))
        });
        for of in old {
            let Some(d) = doc(of.0).filter(|d| d.has(of.1)) else { continue };
            let load: Load = match books.get(of.0) {
                Some(b) => {
                    let all = b.pictures.clone();
                    Arc::new(move |f| all.get(f).map(|b| b.to_vec().into()))
                }
                None => {
                    let files = tab.files.clone();
                    Arc::new(move |f| files.data(f))
                }
            };
            let whole = page.as_ref().filter(|_| of.0 == 0);
            let alone = whole.is_none().then(|| Shot::alone(d, of.1, load));
            let sum = alone.as_ref().map_or_else(|| whole.map_or(0, |p| p.0), Shot::sum);
            let o = self.all.entry(of).or_insert(One { rev: 0, sum: !sum, picture: None, lost: (false, false), size: None, seen: self.turn });
            o.rev = d.rev();
            if std::mem::replace(&mut o.sum, sum) != sum {
                match (alone, &page) {
                    (Some(shot), _) => todo.push((shot, vec![(of, None)])),
                    (None, Some((_, shot))) => match todo.iter_mut().find(|t| t.1[0].1.is_some()) {
                        Some(t) => t.1.push((of, Some(of.1))),
                        None => todo.push((shot.clone(), vec![(of, Some(of.1))])),
                    },
                    _ => {}
                }
            }
        }
        if self.all.len() > MOST {
            let mut ages: Vec<u64> = self.all.values().map(|o| o.seen).collect();
            ages.sort_unstable();
            let from = ages[ages.len() - MOST];
            for (_, o) in self.all.extract_if(|_, o| o.seen < from) {
                if let Some(p) = o.picture {
                    gpu.free(p)
                }
            }
        }
        if !todo.is_empty() {
            let (tell, got) = channel();
            self.work = Some(got);
            let wake = wake.clone();
            let draw = move || {
                for (shot, all) in todo {
                    let page = shot.open();
                    for (of, within) in all {
                        let size = page.seen().into_iter().find(|s| !s.words && within.is_none_or(|i| s.id == i)).map(|s| (s.rect.w, s.rect.h));
                        let picture = within.map_or_else(|| page.small(SIDE), |i| page.small_of(i, SIDE));
                        if tell.send(Drawn { of, picture, size }).is_err() {
                            return;
                        }
                        wake()
                    }
                }
                drop(tell);
                wake()
            };
            if kalka_here::thread::Builder::new().stack_size(STACK).spawn(draw).is_err() {
                self.work = None
            }
        }
        None
    }
}

/// Whether what a picture shows would be lost on a dark ground, and on a light one: it lets the ground be seen,
/// and some of it, as much as a few words, is as dark, or as light. Never on both.
fn lost(px: &[u8]) -> (bool, bool) {
    let (mut all, mut dark, mut light) = (0u32, 0u32, 0u32);
    for p in px.chunks_exact(4).filter(|p| p[3] > 128) {
        let l = (u32::from(p[0]) * 3 + u32::from(p[1]) * 6 + u32::from(p[2])) / 10;
        all += 1;
        dark += u32::from(l < 70);
        light += u32::from(l > 215)
    }
    let is_open = all as usize * 4 < px.len() / 100 * 95;
    let much = |n: u32| is_open && n * 100 >= all.max(1) * 4;
    (much(dark) && dark > light, much(light) && light > dark)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_ground_would_swallow_gets_a_plate() {
        let of = |parts: &[([u8; 4], usize)]| lost(&parts.iter().flat_map(|(p, n)| p.repeat(*n)).collect::<Vec<_>>());
        let (none, ink, paper, blue) = ([0; 4], [10, 10, 12, 255], [250, 250, 250, 255], [47, 91, 234, 255]);
        assert_eq!(of(&[(none, 80), (ink, 20)]), (true, false));
        assert_eq!(of(&[(none, 80), (paper, 20)]), (false, true));
        assert_eq!(of(&[(none, 60), (blue, 30), (ink, 10)]), (true, false));
        // A few words beside a picture.
        assert_eq!(of(&[(none, 80), (blue, 19), (ink, 1)]), (true, false));
        // It has a ground of its own.
        assert_eq!(of(&[(ink, 90), (paper, 10)]), (false, false));
        assert_eq!(of(&[(none, 50), (blue, 50)]), (false, false));
        assert_eq!((of(&[]), of(&[(none, 9)])), ((false, false), (false, false)));
    }
}
