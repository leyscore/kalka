// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pictures of layers, painted by the engine on nothing, at any size.
use crate::links::Links;
use crate::look::Paper;
use crate::picture::Bitmap;
use crate::pdf::Pdf;
use crate::pptx::Deck;
use crate::scene::{Can, Part, Stage};
use crate::svg::{self, Svg};
use crate::{Failed, File, Format, Options, Read, Root, around, safe_name};
use kalka_canvas::{BASE, LAYER, Load, layers_of, open_board};
use kalka_doc::{Doc, Id};
use moteur::{Node, Page};
use std::rc::Rc;

/// The most pixels a picture has on a side, and in all: 480 MB while it is painted.
const MOST: f32 = 16_000.0;
const MOST_IN_ALL: f32 = 120_000_000.0;

/// The engine, for the pages of one document. It lives on one thread, whose stack is `moteur::STACK`.
pub struct Studio(pub(crate) moteur::Engine);

/// A picture, and the part of the canvas it shows, `[x, y, width, height]`.
pub struct Taken {
    pub picture: Bitmap,
    pub area: [f32; 4],
    /// The size at full scale, whatever the picture was reduced to.
    pub size: [f32; 2],
}

pub const TOO_LARGE: &str = "This picture would be too large. Choose a smaller scale.";
/// Whether a picture of this many pixels can be made.
pub fn fits(w: f32, h: f32) -> bool {
    w <= MOST && h <= MOST && w * h <= MOST_IN_ALL
}

const NOTHING: Failed = Failed("There is nothing to export.");

impl Studio {
    /// `load` gives the images and the fonts; the stylesheets are those `d` shows now.
    pub fn new(d: &Doc, load: Load) -> Studio {
        let sheets: Vec<(String, std::sync::Arc<str>)> = d.shown_sheets().iter().map(|s| (s.file.clone(), s.css.clone())).collect();
        Studio(moteur::Engine::with(move |url| {
            let file = url.strip_prefix(BASE)?.split(['?', '#']).next()?;
            sheets.iter().find(|s| s.0 == file).map(|s| s.1.as_bytes().to_vec().into()).or_else(|| load(file))
        }))
    }

    /// Where layers are on the canvas, those that show.
    pub fn roots(&self, d: &Doc, ids: &[Id]) -> Vec<Root> {
        let mut out = vec![];
        for (board, ids) in by_board(d, ids) {
            let (layers, _) = layers_of(&open_board(&self.0, d, board, ""));
            let (x, y) = d.place(board);
            for l in layers.iter().filter(|l| ids.contains(&l.id)) {
                out.push(Root { id: l.id, rect: [l.rect.x + x, l.rect.y + y, l.rect.w, l.rect.h] })
            }
        }
        out.sort_by_key(|r| ids.iter().position(|i| *i == r.id));
        out
    }

    /// Writes layers as a drawing: SVG, PDF and PowerPoint. An SVG has them all as they stand on the canvas,
    /// the two others a page for each.
    pub fn draw(&self, d: &Doc, ids: &[Id], read: Read, o: &Options) -> Result<Vec<File>, Failed> {
        let ids: Vec<Id> = ids.iter().filter(|id| !d.up(**id).skip(1).any(|u| ids.contains(&u))).copied().collect();
        let page = d.page_of(*ids.first().ok_or(NOTHING)?).ok_or(NOTHING)?;
        let paper = Paper::new(d, read, page, &[]);
        let mut links = Links::new(read, &o.name, true, &d.pages()[page].file);
        let bytes = match o.format {
            Format::Svg => self.svg(&paper, &mut links, &ids, &o.name)?,
            Format::Pdf => self.pdf(&paper, &mut links, &ids, &o.name)?,
            Format::Pptx => self.pptx(&paper, &mut links, &ids, &o.name)?,
            _ => return Err(Failed("This format is not a drawing.")),
        };
        Ok(vec![File { path: format!("{}.{}", safe_name(&o.name), o.format.extension()), bytes }])
    }
    /// Where layers draw, all that is outside their boxes included, such as their shadows.
    fn area(&self, d: &Doc, ids: &[Id]) -> Result<[f32; 4], Failed> {
        match self.shoot(d, ids, 1.0, f32::MAX, None) {
            Ok(t) => Ok(t.area),
            Err(NOTHING) => Err(NOTHING),
            Err(_) => Ok(around(&self.roots(d, ids))),
        }
    }
    /// Reads what each layer draws, in the order they are painted. `f` gets the part of a drawing that was asked
    /// for, if that is what the layer is.
    fn scenes<'a>(&self, paper: &Paper<'a>, links: &mut Links<'a>, ids: &[Id], can: Can, from: &dyn Fn(Id) -> [f32; 4], f: &mut dyn FnMut(&moteur::Page, &[Part], Id, Option<Id>, &mut Links<'a>)) {
        let d = paper.doc;
        for (board, mut ids) in by_board(d, ids) {
            let page = open_board(&self.0, d, board, "");
            let at = d.place(board);
            let layers = layers_of(&page).0;
            ids.sort_by_cached_key(|id| layers.iter().position(|l| l.id == *id));
            for id in ids {
                let svg = d.up(id).skip(1).filter(|u| d.node(*u).tag() == "svg").last();
                let Some(node) = page.query(&format!("[{LAYER}=\"{}\"]", svg.unwrap_or(id))) else { continue };
                // Another file than SVG has the drawing without the rest of it.
                let part = svg.filter(|_| !can.any_image).map(|svg| open_board(&self.0, d, board, &part_of(svg, id)));
                let page = part.as_ref().unwrap_or(&page);
                let area = from(id);
                let parts = Stage::new(paper, page, links, can, &|css| open_board(&self.0, d, board, css), [at.0 - area[0], at.1 - area[1]]).parts(node);
                f(page, &parts, id, svg.map(|_| id), links)
            }
        }
    }
    fn svg<'a>(&self, paper: &Paper<'a>, links: &mut Links<'a>, ids: &[Id], name: &str) -> Result<Vec<u8>, Failed> {
        let area = self.area(paper.doc, ids)?;
        let (mut defs, mut body, mut families, mut count) = (String::new(), String::new(), String::new(), 0);
        self.scenes(paper, links, ids, Can { filters: true, any_image: true, groups: true, sharp: 2.0 }, &|_| area, &mut |page, parts, _, only, links| {
            let mut w = Svg::new(paper, page, links, count);
            w.only = only;
            w.parts(parts, 1);
            let (de, bo, fa, co) = w.done();
            defs.push_str(&de);
            body.push_str(&bo);
            families.push_str(&fa);
            count = co
        });
        if body.is_empty() {
            return Err(NOTHING);
        }
        let fonts = svg::fonts(paper, links, &families);
        Ok(svg::file(area[2], area[3], name, &fonts, &defs, &body).into_bytes())
    }
    fn pdf<'a>(&self, paper: &Paper<'a>, links: &mut Links<'a>, ids: &[Id], name: &str) -> Result<Vec<u8>, Failed> {
        let areas: Vec<(Id, [f32; 4])> = ids.iter().filter_map(|id| Some((*id, self.area(paper.doc, &[*id]).ok()?))).collect();
        let ids: Vec<Id> = areas.iter().map(|a| a.0).collect();
        if ids.is_empty() {
            return Err(NOTHING);
        }
        let area = |id: Id| areas.iter().find(|a| a.0 == id).map_or([0.0; 4], |a| a.1);
        let mut out = Pdf::new(paper);
        // The pages are in the order the layers were given.
        for id in ids {
            self.scenes(paper, links, &[id], Can { filters: false, any_image: false, groups: true, sharp: 3.0 }, &area, &mut |page, parts, id, _, _| {
                let a = area(id);
                out.page(page, parts, a[2], a[3])
            })
        }
        Ok(out.done(name))
    }

    fn pptx<'a>(&self, paper: &Paper<'a>, links: &mut Links<'a>, ids: &[Id], name: &str) -> Result<Vec<u8>, Failed> {
        // A slide ends where the layer does: its shadow has no place to go.
        let roots = self.roots(paper.doc, ids);
        let area = |id: Id| roots.iter().find(|r| r.id == id).map_or([0.0; 4], |r| r.rect);
        let mut out = Deck::new(paper);
        for r in &roots {
            self.scenes(paper, links, &[r.id], Can { filters: false, any_image: false, groups: false, sharp: 2.0 }, &area, &mut |page, parts, id, _, _| {
                out.slide(page, parts, id, r.rect[2], r.rect[3])
            })
        }
        out.done(name).ok_or(NOTHING)
    }

    /// Paints layers at `scale`, less when the picture would be wider than `widest`. With no `frame`, the part
    /// of the canvas to show, the picture ends where what they draw does, shadows included, and is never
    /// smaller than their boxes.
    pub fn shoot(&self, d: &Doc, ids: &[Id], scale: f32, widest: f32, frame: Option<[f32; 4]>) -> Result<Taken, Failed> {
        self.shoot_within(d, ids, scale, [widest, f32::MAX], frame)
    }
    /// The same, no wider nor higher than `most`.
    pub fn shoot_within(&self, d: &Doc, ids: &[Id], scale: f32, most: [f32; 2], frame: Option<[f32; 4]>) -> Result<Taken, Failed> {
        let mut cuts: Vec<Cut> = vec![];
        let mut boxes: Vec<Root> = vec![];
        let mut inks: Vec<Root> = vec![];
        // What is in a layer comes with it.
        let ids: Vec<Id> = ids.iter().filter(|id| !d.up(**id).skip(1).any(|u| ids.contains(&u))).copied().collect();
        for (board, mut ids) in by_board(d, &ids) {
            let (x, y) = d.place(board);
            let whole = Rc::new(open_board(&self.0, d, board, ""));
            let layers = layers_of(&whole).0;
            // The one above is painted last, in whatever order they were picked.
            ids.sort_by_cached_key(|id| layers.iter().position(|l| l.id == *id));
            boxes.extend(layers.iter().filter(|l| ids.contains(&l.id)).map(|l| Root { id: l.id, rect: [l.rect.x + x, l.rect.y + y, l.rect.w, l.rect.h] }));
            for id in ids {
                // The engine paints a drawing whole: of a path, the rest of its drawing is hidden.
                let drawing = d.up(id).skip(1).filter(|u| d.node(*u).tag() == "svg").last();
                let page = drawing.map_or_else(|| whole.clone(), |svg| Rc::new(open_board(&self.0, d, board, &part_of(svg, id))));
                let Some(node) = page.query(&format!("[{LAYER}=\"{}\"]", drawing.unwrap_or(id))) else { continue };
                let i = extent(&page, node, &|css| open_board(&self.0, d, board, css));
                if i[2] > 0.0 && i[3] > 0.0 {
                    // It may forget the end of a line far under its words.
                    inks.push(Root { id, rect: [i[0] + x - 2.0, i[1] + y - 2.0, i[2] + 4.0, i[3] + 4.0] });
                    let glass = reads_all(page.ink_of(node));
                    cuts.push(Cut { page, node, x, y, glass })
                }
            }
        }
        if inks.is_empty() && frame.is_none() {
            return Err(NOTHING);
        }
        let all: Vec<Root> = inks.iter().chain(&boxes).copied().collect();
        let mut area = frame.unwrap_or_else(|| around(&all));
        if !area.iter().all(|v| v.is_finite()) || area[2] <= 0.0 || area[3] <= 0.0 {
            return Err(NOTHING);
        }
        let z = scale.min(most[0] / area[2]).min(most[1] / area[3]);
        if frame.is_none() {
            // Pixels start where the canvas has them, so that a sharp edge stays sharp.
            let (x, y) = ((area[0] * z).floor() / z, (area[1] * z).floor() / z);
            area = [x, y, area[0] + area[2] - x, area[1] + area[3] - y]
        }
        let side = |v: f32| (v * z - 0.01).ceil().max(1.0);
        let (w, h) = (side(area[2]), side(area[3]));
        if !fits(w, h) {
            return Err(Failed(TOO_LARGE));
        }
        let mut out = Bitmap { w: w as u32, h: h as u32, pixels: vec![0; w as usize * h as usize * 4] };
        for c in &cuts {
            c.paint(area, z, cuts.len() > 1, &mut out)
        }
        if frame.is_some() {
            return Ok(Taken { picture: out, area, size: [area[2], area[3]] });
        }
        // The room a blur is given is more than it fills.
        let keep = (!boxes.is_empty()).then(|| {
            let b = around(&boxes);
            let first = |v: f32| (v * z + 0.01).floor().max(0.0) as u32;
            [first(b[0] - area[0]).min(out.w), first(b[1] - area[1]).min(out.h), (side(b[0] + b[2] - area[0]) as u32).min(out.w), (side(b[1] + b[3] - area[1]) as u32).min(out.h)]
        });
        let shown = match (out.inked(), keep) {
            (Some(a), Some(b)) => [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])],
            (Some(a), None) => a,
            _ => return Err(NOTHING),
        };
        let [x0, y0, x1, y1] = shown.map(|v| v as f32 / z);
        let picture = if shown == [0, 0, out.w, out.h] { out } else { out.cut(shown) };
        // A pixel of a small picture is several of the canvas: the sides that end with a box end just there.
        let size = keep.map_or([x1 - x0, y1 - y0], |keep| {
            let b = around(&boxes);
            let side = |i: usize| {
                let from = if keep[i].abs_diff(shown[i]) < 2 { b[i] } else { area[i] + shown[i] as f32 / z };
                let to = if keep[i + 2].abs_diff(shown[i + 2]) < 2 { b[i] + b[i + 2] } else { area[i] + shown[i + 2] as f32 / z };
                to - from
            };
            [side(0), side(1)]
        });
        Ok(Taken { picture, area: [area[0] + x0, area[1] + y0, x1 - x0, y1 - y0], size })
    }
}

/// How far an element paints. Frosted glass reads all the page, which the engine counts as its
/// own reach: the same page without it says how far it goes.
pub(crate) fn extent(page: &Page, node: Node, again: &dyn Fn(&str) -> Page) -> [f32; 4] {
    let i = page.ink_of(node);
    if !reads_all(i) {
        return i;
    }
    let bare = again("*,*::before,*::after{backdrop-filter:none!important}");
    page.attr(node, LAYER).and_then(|id| bare.query(&format!("[{LAYER}=\"{id}\"]"))).map_or([0.0; 4], |n| bare.ink_of(n))
}

/// Frosted glass is in what has this reach.
fn reads_all(ink: [f32; 4]) -> bool {
    ink[2].max(ink[3]) >= 1e7
}

fn by_board(d: &Doc, ids: &[Id]) -> Vec<(Id, Vec<Id>)> {
    let mut out: Vec<(Id, Vec<Id>)> = vec![];
    for id in ids {
        let Some(board) = d.artboard_of(*id) else { continue };
        match out.iter_mut().find(|b| b.0 == board) {
            Some(b) => b.1.push(*id),
            None => out.push((board, vec![*id])),
        }
    }
    out
}

/// The CSS that shows a part of a drawing and nothing else of it.
fn part_of(svg: Id, id: Id) -> String {
    let (svg, id) = (format!("[{LAYER}=\"{svg}\"]"), format!("[{LAYER}=\"{id}\"]"));
    format!("{svg}{{background:none!important;border-color:transparent!important;box-shadow:none!important}}{svg} *{{visibility:hidden!important}}{svg} {id},{svg} {id} *{{visibility:visible!important}}")
}

/// One element of a page to paint.
struct Cut {
    page: Rc<moteur::Page>,
    node: moteur::Node,
    /// Where the artboard is on the canvas.
    x: f32,
    y: f32,
    /// It blurs what is behind it.
    glass: bool,
}
impl Cut {
    /// Paints in bands, which keeps the engine's own copy small; at once under frosted glass, which would not see
    /// past the end of a band. `over` puts it on what is there.
    fn paint(&self, area: [f32; 4], z: f32, over: bool, out: &mut Bitmap) {
        const BAND: u32 = 1024;
        // Whole pixels between an artboard and the picture: what it draws is where the canvas has it.
        let at = (((area[0] - self.x) * z).round() as i32, ((area[1] - self.y) * z).round() as i32);
        let row = out.w as usize * 4;
        let high = if self.glass { out.h.max(1) } else { BAND };
        let mut band = vec![];
        for (i, part) in out.pixels.chunks_mut(row * high as usize).enumerate() {
            let (y, h) = (at.1 + i as i32 * high as i32, (part.len() / row) as u32);
            let draw = |to: &mut [u8]| self.page.paint_node(self.node, at.0, y, out.w, h, z, to);
            if !over {
                draw(part);
                continue;
            }
            band.resize(part.len(), 0);
            draw(&mut band);
            for (to, from) in part.chunks_exact_mut(4).zip(band.chunks_exact(4)).filter(|p| p.1[3] != 0) {
                let rest = 255 - u32::from(from[3]);
                for (t, f) in to.iter_mut().zip(from) {
                    *t = (u32::from(*f) + (u32::from(*t) * rest + 127) / 255).min(255) as u8
                }
            }
        }
    }
}
