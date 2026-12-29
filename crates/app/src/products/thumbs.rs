// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The small pictures of products and of the contents of a site, read as their lines come on screen.
use crate::Kalka;
use crate::person::{decode, square};
use kalka_gfx::Gpu;
use kalka_net::Net;
use kalka_sites::{Product, Source};
use kalka_ui::Picture;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Condvar, Mutex};

/// Twice what a line shows, for sharp screens.
const SIDE: u32 = 88;
const THREADS: usize = 4;

/// What waits to be read, the last asked first: it is what is on screen now. `None` ends the threads.
type Wanted = Arc<(Mutex<Option<Vec<Job>>>, Condvar)>;
/// Its name, how wide, and whether it is cut to a square.
type Key = (String, u32, bool);
/// Which picture, how large, and how to have its bytes.
struct Job(Key, Box<dyn FnOnce(&Net) -> Option<Vec<u8>> + Send>);

/// How wide, how high, and its colours.
type Pixels = (u32, u32, Vec<u8>);

struct Line {
    wanted: Wanted,
    asked: HashSet<Key>,
    done: Receiver<(Key, Pixels)>,
    net: Net,
}
impl Drop for Line {
    fn drop(&mut self) {
        if let Ok(mut w) = self.wanted.0.lock() {
            *w = None
        }
        self.wanted.1.notify_all();
        let net = self.net.clone();
        kalka_here::thread::spawn(move || net.stop());
    }
}

#[derive(Default)]
pub struct Thumbs {
    line: RefCell<Option<Line>>,
    here: HashMap<Key, Picture>,
    /// The card has these for nothing.
    gone: Vec<Picture>,
}

impl Thumbs {
    /// The picture of a product, once it is there. It is asked for the first time.
    pub fn of(&self, p: &Product, from: &Source, k: &Kalka) -> Option<Picture> {
        if p.picture.is_empty() {
            return None;
        }
        self.at(&p.picture, SIDE, k, || {
            let (p, from) = (p.clone(), from.clone());
            Box::new(move |net| kalka_sites::picture(net, &p, &from, SIDE * 2).ok())
        })
    }
    /// The picture of this name, `side` pixels wide and high, once it is there. `get` says how to have its bytes.
    pub fn at(&self, name: &str, side: u32, k: &Kalka, get: impl FnOnce() -> Box<dyn FnOnce(&Net) -> Option<Vec<u8>> + Send>) -> Option<Picture> {
        self.get((name.to_string(), side, true), k, get)
    }
    /// The whole of it, at most this wide and high.
    pub fn whole(&self, name: &str, most: u32, k: &Kalka, get: impl FnOnce() -> Box<dyn FnOnce(&Net) -> Option<Vec<u8>> + Send>) -> Option<Picture> {
        self.get((name.to_string(), most, false), k, get)
    }
    fn get(&self, key: Key, k: &Kalka, get: impl FnOnce() -> Box<dyn FnOnce(&Net) -> Option<Vec<u8>> + Send>) -> Option<Picture> {
        let here = self.here.get(&key).copied();
        if here.is_none() {
            let mut line = self.line.borrow_mut();
            let line = line.get_or_insert_with(|| start(k));
            if line.asked.insert(key.clone()) {
                if let Ok(mut w) = line.wanted.0.lock()
                    && let Some(w) = &mut *w
                {
                    w.push(Job(key, get()))
                }
                line.wanted.1.notify_one()
            }
        }
        here
    }
    pub fn is_used(&self) -> bool {
        self.line.borrow().is_some()
    }
    pub fn clear(&mut self) {
        *self.line.borrow_mut() = None;
        self.gone.extend(self.here.drain().map(|h| h.1))
    }
    /// Gives the card what came, and takes back what is over.
    pub fn give(&mut self, gpu: &mut Gpu) {
        self.gone.drain(..).for_each(|p| gpu.free(p));
        if let Some(l) = &*self.line.borrow() {
            for (name, pixels) in l.done.try_iter() {
                if let Some(p) = gpu.add(pixels.0, pixels.1, &pixels.2) {
                    self.here.insert(name, p);
                }
            }
        }
    }
}

fn start(k: &Kalka) -> Line {
    let (tell, done) = channel();
    let wanted: Wanted = Arc::new((Mutex::new(Some(vec![])), Condvar::new()));
    let net = Net::new();
    for _ in 0..THREADS {
        let (wanted, net, tell, wake) = (wanted.clone(), net.clone(), tell.clone(), k.waker());
        kalka_here::thread::spawn(move || work(wanted, net, tell, wake));
    }
    Line { wanted, asked: HashSet::new(), done, net }
}
fn work(wanted: Wanted, net: Net, tell: Sender<(Key, Pixels)>, wake: kalka_canvas::Wake) {
    loop {
        let Ok(mut w) = wanted.0.lock() else { return };
        let Job(key, get) = loop {
            match &mut *w {
                None => return,
                Some(all) => match all.pop() {
                    Some(one) => break one,
                    None => {
                        let Ok(next) = wanted.1.wait(w) else { return };
                        w = next
                    }
                },
            }
        };
        drop(w);
        let whole = |b: &[u8]| {
            let p = decode(b).ok()?;
            let p = if p.width().max(p.height()) > key.1 { p.resize(key.1, key.1, image::imageops::FilterType::Triangle) } else { p };
            Some((p.width(), p.height(), p.into_rgba8().into_raw()))
        };
        let made = get(&net).and_then(|b| if key.2 { square(&b, key.1).ok().map(|p| (key.1, key.1, p)) } else { whole(&b) });
        let Some((w, h, mut pixels)) = made else { continue };
        // The card wants colours that count how much they let through.
        for p in pixels.chunks_exact_mut(4) {
            let a = p[3] as u16;
            p[..3].iter_mut().for_each(|c| *c = (*c as u16 * a / 255) as u8)
        }
        if tell.send((key, (w, h, pixels))).is_err() {
            return;
        }
        wake()
    }
}
