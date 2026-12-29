// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An artboard opened for something else than the screen: an agent that looks at its work, a check.
use crate::ground::Grounds;
use crate::page::{BASE, LAYER, asked_size, page_html};
use crate::work::{Load, app_fonts, open_page, upright};
use kalka_doc::{Doc, Id, Sheet};
use kalka_gfx::Rect;
use std::sync::{Arc, RwLock};

/// The stack a thread needs to open pages.
pub const STACK: usize = moteur::STACK;

/// Everything it takes to open an artboard, away from the document: made on the window's thread, opened
/// on another.
#[derive(Clone)]
pub struct Shot {
    html: String,
    size: (f32, f32),
    sheets: Vec<Sheet>,
    load: Load,
    ground: [u8; 4],
}
impl Shot {
    /// One layer without what is around it, on nothing.
    pub fn alone(d: &Doc, id: Id, load: Load) -> Shot {
        let mut s = Shot::at(d, id, load);
        // As wide as it asks to be, not as the page is.
        s.html = s.html.replacen("</head>", "<style>body{display:flex;align-items:flex-start;width:max-content}</style></head>", 1);
        s.ground = [0; 4];
        s
    }
    /// Changes when what it shows does, but for the files it asks for.
    pub fn sum(&self) -> u64 {
        use std::hash::{DefaultHasher, Hash, Hasher};
        let mut h = DefaultHasher::new();
        self.html.hash(&mut h);
        for s in &self.sheets {
            s.css.hash(&mut h)
        }
        h.finish()
    }
    pub fn at(d: &Doc, artboard: Id, load: Load) -> Shot {
        let (w, h) = asked_size(d, artboard);
        Shot { html: page_html(d, artboard, 0, Grounds::Still), size: (w.unwrap_or(1440.0), h.unwrap_or(900.0)), sheets: d.shown_sheets().to_vec(), load, ground: [255; 4] }
    }
    /// Opens the page. Slow for a large one, and only on a thread with [`STACK`].
    pub fn open(self) -> Eyes {
        app_fonts();
        let load = crate::board::with_sheets(self.load, Arc::new(RwLock::new(self.sheets)));
        let engine = moteur::Engine::with(move |url| load(url.strip_prefix(BASE)?.split(['?', '#']).next()?));
        let mut page = open_page(&engine, &self.html, self.size).0;
        page.set_ground(self.ground);
        Eyes { page }
    }
}

/// A piece of a layer, in CSS pixels from its artboard's corner.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Seen {
    pub id: Id,
    /// A line of the layer's words, not its box.
    pub words: bool,
    pub rect: Rect,
    /// Where it can be seen, what cuts it taken into account.
    pub clip: Rect,
}

/// An artboard's page, open.
pub struct Eyes {
    page: moteur::Page,
}
impl Eyes {
    /// Boxes and lines of text, in the order they are painted.
    pub fn seen(&self) -> Vec<Seen> {
        let of = |n| self.page.attr(n, LAYER)?.parse().ok();
        let boxes = self.page.boxes().filter_map(|b| {
            let words = matches!(b.kind, moteur::Kind::Text);
            let id = match b.kind {
                moteur::Kind::Element => of(b.node)?,
                moteur::Kind::Text => of(self.page.parent(b.node)?)?,
                _ => return None,
            };
            let [x, y, w, h] = b.clip;
            Some(Seen { id, words, rect: upright(b.rect, &b.matrix), clip: Rect::new(x, y, w, h) })
        });
        boxes.collect()
    }
    /// Its layers, one box for each, as a canvas knows them.
    pub fn layers(&self) -> Box<[crate::Layer]> {
        crate::layers_of(&self.page).0
    }
    /// What some CSS properties come to on each layer, once all rules had their say.
    pub fn styles(&self, props: &[&str]) -> Vec<(Id, Vec<String>)> {
        let mut out: Vec<(Id, Vec<String>)> = vec![];
        let mut last = None;
        for b in self.page.boxes().filter(|b| matches!(b.kind, moteur::Kind::Element)) {
            // One in several pieces has a box for each.
            if last.replace(b.node) != Some(b.node)
                && let Some(id) = self.page.attr(b.node, LAYER).and_then(|v| v.parse().ok())
            {
                out.push((id, self.page.styles(b.node, props).into_iter().map(Option::unwrap_or_default).collect()))
            }
        }
        out
    }
    /// The files the page asks for and that are not there.
    pub fn missing(&self) -> &[String] {
        self.page.missing()
    }
    /// The first layer of the page, no larger than `side` each way, in twice as many pixels at most.
    pub fn small(&self, side: f32) -> Option<(u32, u32, Vec<u8>)> {
        let r = self.seen().into_iter().find(|s| !s.words)?.rect;
        let long = r.w.max(r.h);
        (long > 0.0).then(|| self.picture(r, (side / long).min(2.0)))
    }
    /// The same for a layer of it, as it is among the others.
    pub fn small_of(&self, id: Id, side: f32) -> Option<(u32, u32, Vec<u8>)> {
        let r = self.seen().into_iter().find(|s| s.id == id && !s.words)?.rect;
        let long = r.w.max(r.h);
        (long > 0.0).then(|| self.picture(r, (side / long).min(2.0)))
    }
    /// A part of the page on white, `scale` pixels for one of CSS: width, height, RGBA.
    pub fn picture(&self, part: Rect, scale: f32) -> (u32, u32, Vec<u8>) {
        let at = |v: f32| (v * scale).round();
        let (w, h) = (at(part.w).clamp(1.0, 8192.0) as u32, at(part.h).clamp(1.0, 8192.0) as u32);
        let mut px = vec![0; (w * h * 4) as usize];
        self.page.paint(at(part.x) as i32, at(part.y) as i32, w, h, scale, &mut px);
        (w, h, px)
    }
}

/// Draws many pictures written as SVG, one after the other, on a thread with [`STACK`]. They ask for no file.
pub struct Drawer {
    engine: moteur::Engine,
}
impl Default for Drawer {
    fn default() -> Drawer {
        app_fonts();
        Drawer { engine: moteur::Engine::new(|_| None) }
    }
}
impl Drawer {
    /// The drawing in so many pixels: red, green, blue and how much is there, not mixed.
    pub fn draw(&self, svg: &str, w: u32, h: u32) -> Vec<u8> {
        let html = format!("<!doctype html><style>html,body{{margin:0}}svg{{display:block;width:{w}px;height:{h}px}}</style>{svg}");
        let mut page = open_page(&self.engine, &html, (w as f32, h as f32)).0;
        page.set_ground([0; 4]);
        let mut px = vec![0; (w * h * 4) as usize];
        page.paint(0, 0, w, h, 1.0, &mut px);
        for p in px.chunks_exact_mut(4).filter(|p| !matches!(p[3], 0 | 255)) {
            let a = u32::from(p[3]);
            (0..3).for_each(|i| p[i] = ((u32::from(p[i]) * 255 + a / 2) / a).min(255) as u8)
        }
        px
    }
}
