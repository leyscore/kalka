// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers made into files, on a thread of its own: the engine lays the document out again there.
use super::excerpt;
use super::film::{self, Progress, Whole};
use kalka_canvas::Load;
use kalka_doc::{Doc, Id, Kind, name};
use kalka_export::site::{Card, ICON, Launch, SHARED, Target, make_site, roots_of};
use kalka_export::{Bitmap, Excerpt, Failed, File, Format, Options, Root, Setting, Studio, export, file_stem, pack, write_picture};
use kalka_files::{Copy, Folder, PROJECT};
use kalka_notes::about::{self, Sheet};
use kalka_style::value;
use std::sync::Arc;

/// Layers that come out together, and the files they become.
pub struct Set {
    pub count: usize,
    pub name: String,
    pub files: Vec<Setting>,
    /// The film of the page they are: its frames are by their places among them.
    pub film: Option<(Vec<usize>, Whole)>,
}
pub struct Order {
    pub part: Excerpt,
    /// They share the layers of `part`, in order.
    pub sets: Vec<Set>,
    pub load: Load,
    /// Images and fonts inside a page rather than beside it.
    pub embed: bool,
    /// The name of the archive, when there are several files.
    pub archive: String,
    pub progress: Arc<Progress>,
}
pub const NOTHING: Failed = Failed("There is nothing to export.");

/// The one file that comes out: an archive for several.
pub fn make(o: Order) -> Result<File, Failed> {
    let (d, roots) = o.part.open();
    if roots.len() != o.sets.iter().map(|s| s.count).sum::<usize>() {
        return Err(NOTHING);
    }
    let studio = Studio::new(&d, o.load.clone());
    let read = |f: &str| kalka_canvas::whole(&o.load, f);
    let mut all = vec![];
    // Pages for a browser, whose layers are cut another way.
    let mut pages = None;
    let mut next = 0;
    let mut frames = roots.iter();
    for s in &o.sets {
        let first = frames.by_ref().take(s.count).next();
        if let Some((_, w)) = &s.film {
            s.files.iter().filter(|x| x.format.is_film()).for_each(|x| o.progress.awaits(film::pictures_of(&w.film, *x)));
            continue;
        }
        first.into_iter().for_each(|r| s.files.iter().filter(|x| x.format.is_film()).for_each(|x| o.progress.awaits(film::pictures(&d, r.id, *x))))
    }
    for s in &o.sets {
        let from = next;
        next += s.count;
        let ids: Vec<_> = roots[from..next].iter().map(|r| r.id).collect();
        for x in &s.files {
            let name = file_stem(&s.name, *x);
            let options = Options { format: x.format, embed: o.embed, name: name.clone(), ..Options::default() };
            all.push(match x.format {
                f if f.is_picture() => {
                    let bytes = write_picture(&studio.shoot(&d, &ids, x.scale, f32::MAX, None)?.picture, f, x.scale)?;
                    vec![File { path: format!("{name}.{}", f.extension()), bytes }]
                }
                f if f.is_film() && kalka_here::BROWSER => return Err(film::IN_THE_APP),
                f if f.is_film() => {
                    let bytes = match (&s.film, &ids[..]) {
                        (Some((places, w)), _) => {
                            let mut w = w.clone();
                            w.film.all.iter_mut().zip(places).for_each(|(scene, i)| scene.frame = ids[*i]);
                            film::make_whole(&d, w, *x, o.load.clone(), &o.progress)?
                        }
                        (None, [id]) => film::make(&d, *id, *x, o.load.clone(), &o.progress)?,
                        _ => return Err(film::ONLY_FRAMES),
                    };
                    vec![File { path: format!("{name}.{}", f.extension()), bytes }]
                }
                Format::Svg | Format::Pdf | Format::Pptx => studio.draw(&d, &ids, &read, &options)?,
                _ => {
                    let (d, roots) = pages.get_or_insert_with(|| {
                        let (mut d, roots) = o.part.open();
                        studio.cut(&mut d, &roots.iter().map(|r| r.id).collect::<Vec<_>>());
                        (d, roots)
                    });
                    let ids: Vec<_> = roots[from..from + s.count].iter().map(|r| r.id).collect();
                    export(d, &studio.roots(d, &ids), &read, &options)?
                }
            })
        }
    }
    pack(all, &kalka_export::safe_name(&o.archive)).ok_or(NOTHING)
}

/// What the one film of an order will be, tried on a few pictures.
pub fn guess(o: Order) -> Result<film::Guess, Failed> {
    let (d, roots) = o.part.open();
    let ([set], [first, ..]) = (&o.sets[..], &roots[..]) else { return Err(NOTHING) };
    let whole = set.film.as_ref().map(|(places, w)| {
        let mut film = w.film.clone();
        film.all.iter_mut().zip(places).for_each(|(scene, i)| scene.frame = roots[*i].id);
        film
    });
    film::guess(&d, first.id, whole, *set.files.first().ok_or(NOTHING)?, o.load, &o.progress)
}

/// The frames of a page as a web site, with what is said of it in search results and shared links.
pub struct Site {
    part: Excerpt,
    about: about::Site,
    /// Of each frame.
    sheets: Vec<Sheet>,
    /// The layers that are its icon and the pictures of its links, which can be anywhere in the document.
    pictures: Option<Excerpt>,
    uses: Vec<Shows>,
}
/// What a layer is the picture of.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Shows {
    Icon,
    /// The link to one of the frames.
    Link(usize),
}
impl Site {
    /// `name` is what the site is called unless its details say otherwise.
    pub fn of(d: &Doc, ids: &[Id], name: &str) -> Option<Site> {
        let ids = &pages_among(d, ids)[..];
        let mut about = about::site(d);
        if about.name.is_empty() {
            about.name = name.into()
        }
        let mut sheets: Vec<Sheet> = ids.iter().map(|i| about::sheet(d, *i)).collect();
        if about::site(d).name.is_empty() && is_address(name) {
            // The name of a page that was read from elsewhere is where it was: no title for a tab.
            for (s, i) in sheets.iter_mut().zip(ids).filter(|x| x.0.title.is_empty()) {
                s.title = heading(d, *i)
            }
        }
        let all = std::iter::once((Shows::Icon, &about.icon)).chain(sheets.iter().enumerate().map(|(n, s)| (Shows::Link(n), &s.image)));
        let (uses, layers): (Vec<Shows>, Vec<Id>) = all.filter_map(|(u, id)| Some((u, d.by_kalka_id(id).filter(|_| !id.is_empty())?))).unzip();
        Some(Site { part: excerpt(d, ids)?, pictures: excerpt(d, &layers), about, sheets, uses })
    }
    /// What it is called.
    pub fn name(&self) -> &str {
        &self.about.name
    }
    /// Its files, and the fonts it asks for that could not be given.
    pub fn make(self, load: Load, to: Target) -> Result<(Vec<File>, Vec<String>), Failed> {
        let (mut d, roots) = self.part.open();
        let ids: Vec<_> = roots.iter().map(|r| r.id).collect();
        let studio = Studio::new(&d, load.clone());
        let rects = studio.roots(&d, &ids);
        studio.cut(&mut d, &ids);
        let Some(page) = ids.first().and_then(|i| d.page_of(*i)) else { return Err(NOTHING) };
        let roots = roots_of(&d, page, &|i| rects.iter().find(|r| r.id == i).map(|r| r.rect));
        let mut l = Launch { name: self.about.name, address: self.about.address, language: self.about.language, ..Launch::default() };
        l.cards = ids.iter().zip(self.sheets).map(|(i, s)| (*i, Card { title: s.title, description: s.description, image: None })).collect();
        if let Some(p) = &self.pictures {
            let (d, layers) = p.open();
            let studio = Studio::new(&d, load.clone());
            for (layer, shows) in layers.iter().zip(self.uses) {
                // One that draws nothing is left out: the site is worth more than its picture.
                let picture = portrait(&studio, &d, layer.id, shows, 1.0);
                match shows {
                    Shows::Icon => l.icon = picture.and_then(|b| write_picture(&b, Format::Png, 1.0).ok()),
                    Shows::Link(n) => {
                        if let Some(c) = ids.get(n).and_then(|i| l.cards.get_mut(i)) {
                            c.image = picture.and_then(|b| write_picture(&b, Format::Jpg, 1.0).ok())
                        }
                    }
                }
            }
        }
        make_site(&d, &roots, &|f| kalka_canvas::whole(&load, f), &l, to)
    }
}
/// `shop.example.com`, as opposed to a name someone gives.
fn is_address(name: &str) -> bool {
    let name = name.trim();
    let end = name.rsplit('.').next().unwrap_or("");
    name.contains('.') && !name.contains(char::is_whitespace) && end.len() > 1 && end.bytes().all(|b| b.is_ascii_alphabetic())
}
/// What a page is called by what is on it: the name of its artboard, unless that is an address too or says only what
/// kind of thing it is; then its first title. Empty when neither says anything.
fn heading(d: &Doc, id: Id) -> String {
    let own = d.layer_name(id);
    let is_plain = matches!(&*own.to_lowercase(), "" | "frame" | "div" | "main" | "body" | "page" | "home" | "index" | "desktop" | "artboard" | "untitled" | "accueil");
    if !is_plain && !is_address(&own) {
        return own;
    }
    let title = d.walk(id).filter(|i| d.node(*i).kind() == Kind::Element && matches!(d.node(*i).tag(), "h1" | "h2")).map(|i| d.text_of(i).split_whitespace().collect::<Vec<_>>().join(" "));
    title.into_iter().find(|t| (1..=70).contains(&t.chars().count())).unwrap_or_default()
}
/// Artboards without those drawn to be the icon of the site or the picture of a link, and without the sets of variants:
/// they are no pages of it.
pub fn pages_among(d: &Doc, ids: &[Id]) -> Vec<Id> {
    let icon = about::site(d).icon;
    let shown: Vec<(Id, String)> = ids.iter().map(|i| (*i, about::sheet(d, *i).image)).filter(|x| !x.1.is_empty()).collect();
    let is_picture = |i: Id| {
        let id = d.attr(i, name::KALKA_ID);
        let side = |p| value::px(&d.look(i, p)).unwrap_or(0.0);
        // A page can be the picture of another: one drawn for that has its shape.
        let shape = side("width") / side("height").max(1.0);
        !id.is_empty() && (id == icon || (1.7..2.1).contains(&shape) && side("height") <= SHARED[1] as f32 && shown.iter().any(|(of, image)| *of != i && image == id))
    };
    ids.iter().copied().filter(|i| !is_picture(*i) && !kalka_parts::is_set(d, *i)).collect()
}
/// The icon and the picture of a link as the panel shows them.
pub fn portraits(part: &Excerpt, uses: &[Shows], load: Load) -> Vec<Option<Bitmap>> {
    let (d, layers) = part.open();
    let studio = Studio::new(&d, load);
    layers.iter().zip(uses).map(|(l, u)| portrait(&studio, &d, l.id, *u, if *u == Shows::Icon { 0.125 } else { 0.5 })).collect()
}
/// A layer as the icon of a site, whole in a square, or as the picture of a link, cut to its shape. `scale` is how
/// large, of what the files have.
pub fn portrait(studio: &Studio, d: &Doc, id: Id, shows: Shows, scale: f32) -> Option<Bitmap> {
    let [x, y, w, h] = studio.roots(d, &[id]).first()?.rect;
    if w <= 0.0 || h <= 0.0 {
        return None;
    }
    let (frame, pixels) = if shows == Shows::Icon {
        let side = w.max(h);
        ([x + (w - side) / 2.0, y + (h - side) / 2.0, side, side], ICON as f32)
    } else {
        // Of a tall layer, its top: that is where a page says what it is.
        let shape = SHARED[0] as f32 / SHARED[1] as f32;
        let wide = w.min(h * shape);
        ([x + (w - wide) / 2.0, y, wide, wide / shape], SHARED[0] as f32)
    };
    studio.shoot(d, &[id], pixels * scale / frame[2], f32::MAX, Some(frame)).ok().map(|t| t.picture)
}

/// Where layers are: the page, and how many elements come before them there. Not all have an id.
pub fn spots(d: &Doc, ids: &[Id]) -> Vec<(usize, usize)> {
    let mut out = vec![];
    for (p, page) in d.pages().iter().enumerate() {
        out.extend(elements(d, page.body).enumerate().filter(|(_, i)| ids.contains(i)).map(|(n, _)| (p, n)))
    }
    out
}
fn elements(d: &Doc, body: Id) -> impl Iterator<Item = Id> {
    d.walk(body).filter(|i| d.node(*i).kind() == Kind::Element)
}

/// Layers for a file of Figma.
pub struct Fig {
    pub copy: Copy,
    pub picked: Vec<(usize, usize)>,
    pub folder: Folder,
    pub load: Load,
    pub name: String,
}
impl Fig {
    pub fn make(self) -> Result<File, Failed> {
        const FAILED: Failed = Failed("The .fig file could not be made.");
        let d = self.copy.open(&self.name, &self.folder).map_err(|_| FAILED)?;
        let mut picked = vec![];
        for (p, page) in d.pages().iter().enumerate() {
            picked.extend(elements(&d, page.body).enumerate().filter(|(n, _)| self.picked.contains(&(p, *n))).map(|(_, i)| i))
        }
        if picked.len() != self.picked.len() {
            return Err(FAILED);
        }
        let read = |f: &str| if f == PROJECT { self.folder.project() } else { kalka_canvas::whole(&self.load, f) };
        let bytes = kalka_fig::write(&d, Some(&picked), &read).map_err(|_| FAILED)?;
        Ok(File { path: format!("{}.fig", kalka_export::safe_name(&self.name)), bytes })
    }
}

/// Layers as one picture, no wider than `widest`.
pub fn shoot(part: &Excerpt, load: Load, scale: f32, widest: f32) -> Result<Bitmap, Failed> {
    let (d, roots) = part.open();
    let ids: Vec<_> = roots.iter().map(|r| r.id).collect();
    Ok(Studio::new(&d, load).shoot(&d, &ids, scale, widest, None)?.picture)
}

/// What a preview shows of a layer: its picture, its size on the canvas, and whether it needs a light or a dark
/// ground to be seen, when it has none of its own.
pub type Look = Result<(Bitmap, [f32; 2], Option<Ground>), Failed>;
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Ground {
    Light,
    Dark,
}
fn ground(b: &Bitmap) -> Option<Ground> {
    let (mut ink, mut light, mut clear) = (0u64, 0u64, 0usize);
    for p in b.pixels.chunks_exact(4) {
        // Colours are already multiplied by how much they cover.
        (ink, light) = (ink + p[3] as u64, light + (p[0] as u64 * 2 + p[1] as u64 * 5 + p[2] as u64) / 8);
        clear += (p[3] < 128) as usize
    }
    let is = light as f32 / ink.max(1) as f32;
    match clear * 3 > b.pixels.len() / 4 {
        true if is < 0.35 => Some(Ground::Light),
        true if is > 0.85 => Some(Ground::Dark),
        _ => None,
    }
}
/// The preview's width in pixels, for one layer and for one of several, and how much a small one is enlarged.
const WIDEST: [f32; 2] = [560.0, 280.0];
const LARGER: f32 = 2.0;
/// Its height at most, some pixels less than what the graphics card keeps in one piece.
const HIGHEST: f32 = 1000.0;
/// Layers as pictures of themselves.
pub fn looks(parts: Vec<Option<Excerpt>>, load: Load) -> Vec<Look> {
    let widest = WIDEST[(parts.len() > 1) as usize];
    let look = |p: Option<Excerpt>| {
        let (d, roots) = p.ok_or(NOTHING)?.open();
        let ids: Vec<_> = roots.iter().map(|r| r.id).collect();
        let took = Studio::new(&d, load.clone()).shoot_within(&d, &ids, LARGER, [widest, HIGHEST], None)?;
        let on = ground(&took.picture);
        Ok((took.picture, took.size, on))
    };
    parts.into_iter().map(look).collect()
}

/// Layers as a picture that takes whole pixels of the canvas, two of its own for each, and where it goes.
pub fn raster(part: &Excerpt, load: Load) -> Result<(Vec<u8>, [f32; 4]), Failed> {
    const SCALE: f32 = 2.0;
    const WIDEST: f32 = 8192.0;
    let (d, roots) = part.open();
    let ids: Vec<_> = roots.iter().map(|r| r.id).collect();
    let studio = Studio::new(&d, load);
    let [x, y, w, h] = studio.shoot(&d, &ids, SCALE, WIDEST, None)?.area;
    let (left, top) = ((x + 0.01).floor(), (y + 0.01).floor());
    let area = [left, top, (x + w - 0.01).ceil() - left, (y + h - 0.01).ceil() - top];
    let got = studio.shoot(&d, &ids, SCALE, WIDEST, Some(area))?.picture;
    Ok((write_picture(&got, Format::Png, got.w as f32 / area[2])?, area))
}

pub fn svg(part: &Excerpt, load: Load) -> Result<String, Failed> {
    let (d, roots) = part.open();
    let ids: Vec<_> = roots.iter().map(|r| r.id).collect();
    let files = Studio::new(&d, load.clone()).draw(&d, &ids, &|f| kalka_canvas::whole(&load, f), &Options { format: Format::Svg, embed: true, name: ids.first().map_or_else(String::new, |i| d.layer_name(*i).to_string()), ..Options::default() })?;
    String::from_utf8(files.into_iter().next().ok_or(NOTHING)?.bytes).map_err(|_| NOTHING)
}

/// What layers can be written as, for another program.
#[derive(Clone, Copy)]
pub enum Code {
    Css,
    Svg,
    Of(Format),
}
/// Layers as code: the markup and its styles only, whose pictures stay the files they are.
pub fn code(part: &Excerpt, load: Load, to: Code) -> Result<String, Failed> {
    let format = match to {
        Code::Css => return css(part, load),
        Code::Svg => return svg(part, load),
        Code::Of(f) => f,
    };
    let (mut d, roots) = part.open();
    let ids: Vec<_> = roots.iter().map(|r| r.id).collect();
    let studio = Studio::new(&d, load.clone());
    studio.cut(&mut d, &ids);
    let files = export(&d, &studio.roots(&d, &ids), &|f| kalka_canvas::whole(&load, f), &Options { format, fragment: true, ..Options::default() })?;
    String::from_utf8(files.into_iter().next().ok_or(NOTHING)?.bytes).map_err(|_| NOTHING)
}

pub fn css(part: &Excerpt, load: Load) -> Result<String, Failed> {
    let (d, ids) = part.open();
    let roots: Vec<Root> = Studio::new(&d, load.clone()).roots(&d, &ids.iter().map(|r| r.id).collect::<Vec<_>>());
    Ok(kalka_export::css_of(&d, &roots, &|f| kalka_canvas::whole(&load, f)))
}
