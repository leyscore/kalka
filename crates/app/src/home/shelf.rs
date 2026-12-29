// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The pictures of the documents Home lists. Each is drawn once, by the engine, on a thread of its own, and
//! kept in the app's folder until the document changes.
use super::folder::Tint;
use kalka_canvas::{Shot, Wake};
use kalka_doc::Doc;
use kalka_files::Folder;
use kalka_gfx::{Gpu, Picture, Rect};
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};

/// The size of a picture, in pixels: twice a sheet's.
const SIZE: (u32, u32) = (480, 300);
/// Behind frames that do not fill it.
const BEHIND: [u8; 4] = [0xec, 0xec, 0xea, 255];

/// The picture of a document.
#[derive(Default)]
pub struct Cover {
    /// How its place looked when it was drawn.
    stamp: u64,
    shown: Option<Picture>,
    pub(super) tint: Tint,
}
impl Cover {
    pub fn picture(&self) -> Option<Picture> {
        self.shown
    }
}

struct Drawn {
    path: PathBuf,
    stamp: u64,
    /// Nothing for a document that is empty or gone.
    pixels: Option<Vec<u8>>,
    tint: Tint,
}

/// The documents to draw, each with the stamp of the picture there is.
type List = Vec<(PathBuf, u64)>;

#[derive(Default)]
pub struct Shelf {
    folder: Option<PathBuf>,
    covers: HashMap<PathBuf, Cover>,
    line: Option<(Sender<List>, Receiver<Drawn>)>,
}

impl Shelf {
    pub fn keep_in(&mut self, folder: PathBuf) {
        self.folder = Some(folder);
        self.line = None
    }
    pub fn of(&self, path: &Path) -> Option<&Cover> {
        self.covers.get(path)
    }
    /// Brings up to date the pictures of these documents, the first one first, and only theirs.
    pub fn want(&mut self, all: Vec<PathBuf>, wake: Wake) {
        let line = self.line.get_or_insert_with(|| start(self.folder.clone(), wake));
        let all = all.into_iter().map(|p| {
            let stamp = self.covers.get(&p).map_or(0, |c| c.stamp);
            (p, stamp)
        });
        let _ = line.0.send(all.collect());
    }
    /// Lets go of the pictures of the other documents.
    pub fn only(&mut self, gpu: &mut Gpu, all: &[PathBuf]) {
        for (_, c) in self.covers.extract_if(|p, _| !all.contains(p)) {
            if let Some(p) = c.shown {
                gpu.free(p)
            }
        }
    }
    /// Gives the card what was drawn.
    pub fn give(&mut self, gpu: &mut Gpu) {
        let Some((_, done)) = &self.line else { return };
        for d in done.try_iter() {
            let c = self.covers.entry(d.path).or_default();
            if let Some(old) = c.shown.take() {
                gpu.free(old)
            }
            *c = Cover { stamp: d.stamp, shown: d.pixels.and_then(|p| gpu.add(SIZE.0, SIZE.1, &p)), tint: d.tint }
        }
    }
}

fn start(folder: Option<PathBuf>, wake: Wake) -> (Sender<List>, Receiver<Drawn>) {
    let (ask, asked) = channel::<List>();
    let (tell, told) = channel();
    let work = move || {
        move |mut all: List, asked: &Receiver<List>| {
            let mut i = 0;
            loop {
                // A newer list takes the place of what is left of this one.
                if let Some(newer) = asked.try_iter().last() {
                    (all, i) = (newer, 0)
                }
                let Some((path, had)) = all.get(i) else { break };
                i += 1;
                // A document nobody thought of must not end the pictures of the others.
                let Ok(Some(d)) = std::panic::catch_unwind(|| cover(path, *had, folder.as_deref())) else { continue };
                if tell.send(d).is_err() {
                    return false;
                }
                wake()
            }
            true
        }
    };
    // Without this thread, folders stay without pictures.
    let _ = kalka_here::line::each(kalka_here::thread::Builder::new().name("covers".into()).stack_size(kalka_canvas::STACK), asked, work);
    (ask, told)
}

/// The picture of a document that is not as it was at `had`.
fn cover(path: &Path, had: u64, folder: Option<&Path>) -> Option<Drawn> {
    if path == Path::new(super::files::EXAMPLE) {
        // It never changes.
        let (d, place, added) = (had == 0).then(crate::welcome::sample::read)??;
        let pixels = draw(&d, place, added)?;
        return Some(Drawn { path: path.into(), stamp: 1, tint: Tint::of(&pixels), pixels: Some(pixels) });
    }
    let stamp = Folder::look(path).map_or(0, |f| f.seen());
    if stamp == had {
        return None;
    }
    let done = |pixels: Option<Vec<u8>>| {
        let tint = pixels.as_deref().map(Tint::of).unwrap_or_default();
        Some(Drawn { path: path.into(), stamp, pixels, tint })
    };
    if stamp == 0 {
        return done(None);
    }
    let mut h = std::hash::DefaultHasher::new();
    path.hash(&mut h);
    let mine = format!("{:016x}-", h.finish());
    let kept = folder.map(|f| f.join(format!("{mine}{stamp:016x}.png")));
    if let Some(i) = kept.as_ref().and_then(|p| image::open(p).ok()).filter(|i| (i.width(), i.height()) == SIZE) {
        return done(Some(i.into_rgba8().into_raw()));
    }
    let (d, place) = kalka_files::open(path).ok()?;
    let pixels = draw(&d, place, Default::default());
    if let (Some(px), Some(to), Some(f)) = (&pixels, kept, folder) {
        let _ = kalka_here::fs::create_dir_all(f);
        for old in kalka_here::fs::read_dir(f).into_iter().flatten().flatten().filter(|e| e.file_name().to_string_lossy().starts_with(&mine)) {
            let _ = kalka_here::fs::remove_file(old.path());
        }
        let _ = image::save_buffer(to, px, SIZE.0, SIZE.1, image::ColorType::Rgba8);
    }
    done(pixels)
}

/// The frame someone chose, else the first page with something on it: the top of its first frame, or up to three phones side by side.
/// `added` are files that are in no folder, such as the fonts of a document read from memory.
fn draw(d: &Doc, place: Folder, added: HashMap<String, Arc<[u8]>>) -> Option<Vec<u8>> {
    let chosen = kalka_files::thumbnail(d).map(|i| vec![i]);
    let boards = chosen.or_else(|| d.pages().iter().map(|p| d.layers(p.body).filter(|i| !d.has_attr(*i, kalka_doc::name::HIDDEN)).take(3).collect::<Vec<_>>()).find(|b| !b.is_empty()))?;
    let load: kalka_canvas::Load = Arc::new(move |f| added.get(f).map(|b| b.clone().into()).or_else(|| place.on_disk(f).and_then(kalka_canvas::Data::file)).or_else(|| Some(place.read(f)?.into())));
    let mut open = vec![];
    for id in boards {
        let eyes = Shot::at(d, id, load.clone()).open();
        let Some(r) = eyes.seen().first().map(|s| s.rect).filter(|r| r.w >= 1.0 && r.h >= 1.0) else { continue };
        let narrow = is_phone(&r);
        if narrow || open.is_empty() {
            open.push((eyes, r))
        }
        if !narrow {
            break;
        }
    }
    let first = open.first()?.1;
    if !is_phone(&first) {
        open.truncate(1)
    }
    let mut out: Vec<u8> = BEHIND.repeat((SIZE.0 * SIZE.1) as usize);
    for (r, at, scale, i) in places(&open.iter().map(|o| o.1).collect::<Vec<_>>()) {
        let seen = Rect::new(r.x, r.y, r.w, r.h.min((SIZE.1 as f32 - at.1) / scale));
        let (w, h, px) = open[i].0.picture(seen, scale);
        lay(&mut out, (w, h, &px), (at.0 as u32, at.1 as u32))
    }
    Some(out)
}

fn is_phone(r: &Rect) -> bool {
    r.w < 600.0 && r.w < r.h * 0.8
}

/// Where each frame goes, and at what scale: a wide one fills the picture from its top, phones stand in a row.
fn places(boards: &[Rect]) -> Vec<(Rect, (f32, f32), f32, usize)> {
    const PHONE: f32 = 128.0;
    const GAP: f32 = 24.0;
    let (w, h) = (SIZE.0 as f32, SIZE.1 as f32);
    let Some(first) = boards.first() else { return vec![] };
    if !is_phone(first) {
        // Something small is not blown up.
        let scale = (w / first.w).min(2.0);
        let at = (((w - first.w * scale) / 2.0).round(), ((h - first.h * scale) / 2.0).max(0.0).round());
        return vec![(*first, at, scale, 0)];
    }
    let n = boards.len() as f32;
    let left = (w - n * PHONE - (n - 1.0) * GAP) / 2.0;
    boards.iter().enumerate().map(|(i, r)| (*r, (left + i as f32 * (PHONE + GAP), GAP), PHONE / r.w, i)).collect()
}

/// Puts a picture on another one, cut where it goes out.
fn lay(on: &mut [u8], (w, h, px): (u32, u32, &[u8]), at: (u32, u32)) {
    let wide = w.min(SIZE.0.saturating_sub(at.0)) as usize * 4;
    for y in 0..h.min(SIZE.1.saturating_sub(at.1)) {
        let to = ((at.1 + y) * SIZE.0 + at.0) as usize * 4;
        let from = (y * w) as usize * 4;
        on[to..to + wide].copy_from_slice(&px[from..from + wide])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(p: &[u8], x: u32, y: u32) -> [u8; 4] {
        let i = ((y * SIZE.0 + x) * 4) as usize;
        p[i..i + 4].try_into().unwrap()
    }

    #[test]
    fn a_document_is_drawn_once_and_again_when_it_changes() {
        let dir = std::env::temp_dir().join(format!("kalka-covers-{}", kalka_here::run_number()));
        let _ = kalka_here::fs::remove_dir_all(&dir);
        kalka_here::fs::create_dir_all(&dir).unwrap();
        let work = move || {
            let mut d = kalka_files::blank();
            let id = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 1440.0, 1024.0));
            d.set_style(id, "background-color", "#ff0000");
            let to = dir.join("Pomelo.kalka");
            let save = |d: &Doc| kalka_files::Folder::default().save_as(&kalka_files::Copier::default().copy(d), &Default::default(), &to).unwrap();
            save(&d);
            let kept = dir.join("covers");
            let first = cover(&to, 0, Some(&kept)).unwrap();
            let p = first.pixels.unwrap();
            assert_eq!((at(&p, 0, 0), at(&p, 479, 299)), ([255, 0, 0, 255], [255, 0, 0, 255]));
            assert_ne!(first.tint, Tint::default());
            assert!(cover(&to, first.stamp, Some(&kept)).is_none(), "nothing changed");
            assert_eq!(kalka_here::fs::read_dir(&kept).unwrap().count(), 1);
            // From the disk, by another run of the app.
            assert_eq!(cover(&to, 0, Some(&kept)).unwrap().pixels.unwrap(), p);

            d.set_style(id, "background-color", "#0000ff");
            // Larger too: a file written in the same second can look the same.
            kalka_files::add_artboard(&mut d, 0, "Other", (1500.0, 0.0, 100.0, 100.0));
            save(&d);
            let next = cover(&to, first.stamp, Some(&kept)).unwrap();
            assert_eq!(at(next.pixels.as_ref().unwrap(), 9, 9), [0, 0, 255, 255]);
            assert_eq!(kalka_here::fs::read_dir(&kept).unwrap().count(), 1, "the old one is gone");

            // The frame someone chose comes before the first.
            let chosen = kalka_files::add_artboard(&mut d, 0, "Chosen", (0.0, 2000.0, 1440.0, 1024.0));
            d.set_style(chosen, "background-color", "#00ff00");
            assert!(kalka_files::set_thumbnail(&mut d, Some(chosen)));
            save(&d);
            assert_eq!(at(&cover(&to, next.stamp, Some(&kept)).unwrap().pixels.unwrap(), 9, 9), [0, 255, 0, 255]);

            assert!(cover(&dir.join("gone.kalka"), 0, None).is_none());
            assert!(cover(&dir.join("gone.kalka"), 7, None).unwrap().pixels.is_none());
            kalka_here::fs::remove_dir_all(dir).unwrap()
        };
        kalka_here::thread::Builder::new().stack_size(kalka_canvas::STACK).spawn(work).unwrap().join().unwrap()
    }

    #[test]
    fn phones_stand_side_by_side() {
        let phone = Rect::new(0.0, 0.0, 390.0, 844.0);
        let all = places(&[phone; 3]);
        assert_eq!(all.len(), 3);
        assert_eq!(all[0].1.0 + all[2].1.0 + 128.0, 480.0);
        let page = places(&[Rect::new(0.0, 0.0, 1440.0, 5000.0)]);
        assert_eq!((page[0].1, page[0].2), ((0.0, 0.0), 1.0 / 3.0));
        let button = places(&[Rect::new(0.0, 0.0, 100.0, 40.0)]);
        assert_eq!((button[0].1, button[0].2), ((140.0, 110.0), 2.0))
    }
}
