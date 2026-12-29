// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! PowerPoint: a slide a layer. Words, boxes, lines and icons are PowerPoint's own, which people can change; what
//! it has no shape for is a picture.
use crate::ground::{Image, Paint, Rect, Stop};
use crate::look::Paper;
use crate::outline::{Outline, outlines, then};
use crate::pdf::{bleed, on};
use crate::picture::Bitmap;
use crate::scene::*;
use crate::soft::soft;
use crate::svg::{dashes, rgba, round_length};
use crate::{Format, write_picture};
use kalka_doc::{Id, escape_attr, escape_text};
use kalka_files::Writer;
use kalka_style::Rgba;
use kalka_style::letters::unquoted;
use kalka_style::value::list;
use moteur::{Page, Seg};
use std::collections::HashMap;
use std::rc::Rc;

/// The width of a slide, and of one taller than it is wide: 13.333 and 7.5 inches, in the 914,400ths of an inch
/// PowerPoint counts in.
const WIDE: f32 = 12_191_695.0;
const TALL: f32 = 6_858_000.0;
/// The most a slide may measure on a side.
const MOST: f32 = 51_206_400.0;
/// How many of those a hundredth of a point has, which sizes of letters are in.
const POINT: f32 = 127.0;

const XML: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";
const SPACES: &str = " xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\"";
const LINKS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const TREE: &str = "<p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"0\" cy=\"0\"/><a:chOff x=\"0\" y=\"0\"/><a:chExt cx=\"0\" cy=\"0\"/></a:xfrm></p:grpSpPr>";

pub(crate) struct Deck<'a, 'b> {
    paper: &'b Paper<'a>,
    /// The size of the slides, which the first one sets.
    size: [f32; 2],
    slides: Vec<Slide>,
    /// The pictures of the file: their bytes and the end of their name.
    media: Vec<(Vec<u8>, &'static str)>,
    images: HashMap<*const Image, Option<(usize, Rc<Image>)>>,
}
#[derive(Default)]
struct Slide {
    out: String,
    back: String,
    /// The pictures it shows, by their place in the file.
    shows: Vec<usize>,
    /// The number of the next element.
    next: usize,
}
/// Where what is being written goes.
#[derive(Clone)]
struct Place {
    /// Units a pixel of the page has, and where its corner is.
    k: f32,
    x: f32,
    y: f32,
    /// How much all around lets through.
    fade: f32,
    name: Rc<str>,
}

impl<'a, 'b> Deck<'a, 'b> {
    pub fn new(paper: &'b Paper<'a>) -> Self {
        Deck { paper, size: [0.0; 2], slides: vec![], media: vec![], images: HashMap::new() }
    }

    /// Adds a slide that shows a layer of this size, in the middle.
    pub fn slide(&mut self, page: &Page, parts: &[Part], id: Id, w: f32, h: f32) {
        let (w, h) = (w.max(1.0), h.max(1.0));
        if self.slides.is_empty() {
            let wide = if w >= h { WIDE } else { TALL.min(MOST * w / h) };
            // PowerPoint has no slide under an inch.
            self.size = [wide, wide * h / w].map(|v| v.max(914_400.0).round())
        }
        let k = (self.size[0] / w).min(self.size[1] / h);
        let name = self.paper.doc.layer_name(id).into();
        let at = Place { k, x: (self.size[0] - w * k) / 2.0, y: (self.size[1] - h * k) / 2.0, fade: 1.0, name };
        let mut s = Slide { next: 2, ..Slide::default() };
        self.parts(&mut s, page, parts, at, [w, h]);
        self.slides.push(s)
    }

    /// Slides have no groups: what holds for one holds for each of its parts.
    fn flat<'p>(&self, parts: &'p [Part], at: &Place, out: &mut Vec<(&'p Part, Place)>) {
        for p in parts {
            match p {
                Part::Group(g) => {
                    let name = g.id.map_or_else(|| at.name.clone(), |id| self.paper.doc.layer_name(id).into());
                    self.flat(&g.parts, &Place { fade: at.fade * g.opacity, name, ..at.clone() }, out)
                }
                p => out.push((p, at.clone())),
            }
        }
    }
    fn parts(&mut self, s: &mut Slide, page: &Page, parts: &[Part], at: Place, whole: [f32; 2]) {
        let mut all = vec![];
        self.flat(parts, &at, &mut all);
        // The words of a paragraph are one box, over all that is behind any of them.
        let mut words: HashMap<_, (usize, Vec<(&Text, f32)>)> = HashMap::new();
        for (i, (p, at)) in all.iter().enumerate() {
            if let (Some(me), Part::Text(t)) = (paragraph(p), p) {
                let w = words.entry(me).or_default();
                w.0 = i;
                w.1.push((t, at.fade))
            }
        }
        for (i, (p, at)) in all.iter().enumerate() {
            match p {
                Part::Group(_) => {}
                Part::Shape(b) => {
                    let full = |r: Rect| r[0] <= 0.5 && r[1] <= 0.5 && r[0] + r[2] >= whole[0] - 0.5 && r[1] + r[3] >= whole[1] - 0.5;
                    let fits = at.x < 1.0 && at.y < 1.0;
                    match &b.fills[..] {
                        // The first of all, as large as the slide, is the slide's own colour.
                        [Fill { paint: Paint::Color(c), inside, .. }] if s.out.is_empty() && s.back.is_empty() && fits && at.fade >= 1.0 && c.a >= 1.0 && b.turn.is_none() && b.round.is_square() && full(inside.rect) && b.inner.is_empty() && b.outline.is_none() && b.border.iter().all(|e| e.width <= 0.0) => {
                            s.back = format!("<p:bg><p:bgPr>{}<a:effectLst/></p:bgPr></p:bg>", solid(*c))
                        }
                        _ => self.shape(s, b, at),
                    }
                }
                Part::Photo(p) => self.photo(s, &p.image, p.rect, &p.inside, p.turn, at),
                Part::Shot(p) => self.shot(s, &p.picture, p.rect, at),
                // A bullet is a shape.
                Part::Text(t) if !t.run.shape.is_empty() => s.path(&t.run.shape, t.turn, at, &solid(faded(rgba(t.run.color), at.fade)), ""),
                Part::Text(_) => {
                    let Some((_, runs)) = paragraph(p).and_then(|me| words.get(&me)).filter(|w| w.0 == i) else { continue };
                    let parts = columns(lines(runs));
                    for part in &parts {
                        s.text(part, parts.len() == 1, at)
                    }
                }
                Part::Drawing(d) => {
                    // Drawings are named after themselves.
                    let at = Place { name: self.paper.doc.layer_name(d.id).into(), ..at.clone() };
                    for o in outlines(self.paper, page, d.node, d.rect).iter().flatten() {
                        s.outline(o, d.turn, &at)
                    }
                }
            }
        }
    }

    fn shape(&mut self, s: &mut Slide, b: &Shape, at: &Place) {
        let full = b.is_full() && at.fade >= 1.0;
        let mut effects = String::new();
        match &b.shadows[..] {
            [] => {}
            // One of its own follows the box, but shows through a clear one and can't be larger.
            [w] if full && w.spread == 0.0 && w.blur > 1.0 => effects = shade("outerShdw", w, b.turn, at),
            all => {
                for w in all.iter().rev() {
                    self.shadow(s, b, w, at)
                }
            }
        }
        if let [w] = &b.inner[..] {
            effects = shade("innerShdw", w, b.turn, at)
        }
        let around = b.border[0];
        let even = b.border.iter().all(|e| *e == around) && around.width > 0.0 && around.color.0.a > 0.0;
        let n = b.fills.len();
        for (i, f) in b.fills.iter().enumerate() {
            let top = i + 1 == n;
            if let Paint::Image(image) = &f.paint {
                self.photo(s, image, f.tile, &f.inside, b.turn, at);
                continue;
            }
            // The fill and the line are one box when both go around the same edge.
            let one = top && even && f.inside == b.round;
            // PowerPoint draws a line astride the edge, CSS inside it.
            let form = if one { b.round.grown(-around.width / 2.0) } else { f.inside };
            let line = if one { line(&around, round_length(&form), b.turn, at) } else { String::new() };
            let fill = paint(&f.paint, form.rect, at.fade);
            s.form(&form, b.turn, at, &fill, &line, if top { &effects } else { "" });
            if one {
                self.outer(s, b, at);
                return;
            }
        }
        for l in strokes(&b.round, &b.border) {
            s.stroke(&l, b.turn, at)
        }
        self.outer(s, b, at)
    }
    fn outer(&mut self, s: &mut Slide, b: &Shape, at: &Place) {
        if let Some((e, by)) = b.outline {
            for l in strokes(&b.round.grown(by + e.width), &[e; 4]) {
                s.stroke(&l, b.turn, at)
            }
        }
    }
    /// A shadow PowerPoint can't cast, as a picture under the box.
    fn shadow(&mut self, s: &mut Slide, b: &Shape, w: &Shadow, at: &Place) {
        let cast = b.round.grown(w.spread).moved(w.x, w.y);
        let color = w.color.with_alpha(w.color.a * at.fade);
        if w.blur <= 0.0 && b.is_full() {
            return s.form(&cast, b.turn, at, &solid(color), "", "");
        }
        let area = grown(cast.rect, w.blur * 1.5 + 1.0);
        let Some(p) = soft(&cast.path(), area, w.blur, false) else { return };
        let z = p.w as f32 / p.rect[2];
        // None of it is seen through the box itself.
        let under = if b.is_full() { vec![0.0; p.alpha.len()] } else { crate::soft::coverage(&b.round.path(), p.rect, z, p.w, p.h) };
        let c = [color.r, color.g, color.b].map(|v| (v * 255.0).round() as u8);
        let pixels = p.alpha.iter().zip(under).flat_map(|(a, u)| [c[0], c[1], c[2], (f32::from(*a) * color.a * (1.0 - u)).round() as u8]).collect();
        if let Some(m) = self.png(p.w as u32, p.h as u32, pixels) {
            s.picture(m, p.rect, None, &Round { rect: p.rect, ..Round::default() }, b.turn, &Place { fade: 1.0, ..at.clone() })
        }
    }

    fn png(&mut self, w: u32, h: u32, rgba: Vec<u8>) -> Option<usize> {
        let mut out = std::io::Cursor::new(vec![]);
        image::RgbaImage::from_raw(w, h, rgba)?.write_to(&mut out, image::ImageFormat::Png).ok()?;
        self.media.push((out.into_inner(), "png"));
        Some(self.media.len() - 1)
    }
    fn shot(&mut self, s: &mut Slide, b: &Bitmap, r: Rect, at: &Place) {
        let Ok(bytes) = write_picture(b, Format::Png, 1.0) else { return };
        self.media.push((bytes, "png"));
        s.picture(self.media.len() - 1, r, None, &Round { rect: r, ..Round::default() }, None, at)
    }
    fn photo(&mut self, s: &mut Slide, image: &Rc<Image>, r: Rect, inside: &Round, turn: Option<Turn>, at: &Place) {
        let key = Rc::as_ptr(image);
        if !self.images.contains_key(&key) {
            let m = self.read(image).map(|m| (m, image.clone()));
            self.images.insert(key, m);
        }
        let Some(Some((m, _))) = self.images.get(&key) else { return };
        // The box may be larger than the picture.
        let (x, y) = (r[0].max(inside.rect[0]), r[1].max(inside.rect[1]));
        let seen = [x, y, (r[0] + r[2]).min(inside.rect[0] + inside.rect[2]) - x, (r[1] + r[3]).min(inside.rect[1] + inside.rect[3]) - y];
        if seen[2] <= 0.0 || seen[3] <= 0.0 {
            return;
        }
        let same = (0..4).all(|i| (seen[i] - inside.rect[i]).abs() < 0.6);
        let form = Round { rect: seen, radii: if same { inside.radii } else { Default::default() } };
        let sides = [(seen[0] - r[0]) / r[2], (seen[1] - r[1]) / r[3], (r[0] + r[2] - seen[0] - seen[2]) / r[2], (r[1] + r[3] - seen[1] - seen[3]) / r[3]];
        s.picture(*m, seen, Some(sides), &form, turn, at)
    }
    /// Keeps a picture of the document as its file when PowerPoint reads it the same.
    fn read(&mut self, i: &Image) -> Option<usize> {
        use image::ImageDecoder;
        let mut d = image::ImageReader::new(std::io::Cursor::new(&i.bytes)).with_guessed_format().ok()?.into_decoder().ok()?;
        let turn = d.orientation().ok()?;
        let kind = match i.mime {
            "image/png" => Some("png"),
            "image/jpeg" => Some("jpeg"),
            "image/gif" => Some("gif"),
            _ => None,
        };
        if let Some(kind) = kind.filter(|_| turn == image::metadata::Orientation::NoTransforms) {
            self.media.push((i.bytes.clone(), kind));
            return Some(self.media.len() - 1);
        }
        let mut p = image::DynamicImage::from_decoder(d).ok()?;
        p.apply_orientation(turn);
        let p = p.into_rgba8();
        let mut rgb: Vec<u8> = p.pixels().flat_map(|p| [p[0], p[1], p[2]]).collect();
        bleed(p.width() as usize, p.as_raw().as_chunks::<4>().0, &mut rgb);
        let all = rgb.as_chunks::<3>().0.iter().zip(p.pixels()).flat_map(|(c, p)| [c[0], c[1], c[2], p[3]]).collect();
        self.png(p.width(), p.height(), all)
    }

    /// The file; `None` when it has no slide.
    pub fn done(self, title: &str) -> Option<Vec<u8>> {
        if self.slides.is_empty() {
            return None;
        }
        let mut z = Writer::new(vec![]);
        let of = |kind: &str| format!("application/vnd.openxmlformats-officedocument.{kind}+xml");
        let mut types = format!("{XML}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/>");
        for kind in ["png", "jpeg", "gif"] {
            types.push_str(&format!("<Default Extension=\"{kind}\" ContentType=\"image/{kind}\"/>"))
        }
        let mut part = |name: &str, kind: String| types.push_str(&format!("<Override PartName=\"/{name}\" ContentType=\"{kind}\"/>"));
        part("ppt/presentation.xml", of("presentationml.presentation.main"));
        part("ppt/slideMasters/slideMaster1.xml", of("presentationml.slideMaster"));
        part("ppt/slideLayouts/slideLayout1.xml", of("presentationml.slideLayout"));
        part("ppt/theme/theme1.xml", of("theme"));
        part("docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml".into());
        let mut all = vec![("slideMaster", "slideMasters/slideMaster1.xml".to_string()), ("theme", "theme/theme1.xml".into())];
        let mut ids = String::new();
        let mut files: Vec<(String, String)> = vec![];
        for (i, s) in self.slides.iter().enumerate() {
            let name = format!("slides/slide{}.xml", i + 1);
            part(&format!("ppt/{name}"), of("presentationml.slide"));
            ids.push_str(&format!("<p:sldId id=\"{}\" r:id=\"rId{}\"/>", 256 + i, i + 3));
            files.push((format!("ppt/{name}"), format!("{XML}<p:sld{SPACES}><p:cSld>{}<p:spTree>{TREE}{}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>", s.back, s.out)));
            let shows = s.shows.iter().map(|m| ("image", format!("../media/image{}.{}", m + 1, self.media[*m].1)));
            files.push((format!("ppt/slides/_rels/slide{}.xml.rels", i + 1), links(std::iter::once(("slideLayout", "../slideLayouts/slideLayout1.xml".to_string())).chain(shows))));
            all.push(("slide", name))
        }
        types.push_str("</Types>");
        let mut said = String::new();
        escape_text(&mut said, &clean(title));
        let [w, h] = self.size.map(units);
        files.extend([
            ("_rels/.rels".to_string(), links([("officeDocument", "ppt/presentation.xml".to_string()), ("http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml".into())])),
            ("docProps/core.xml".into(), format!("{XML}<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>{said}</dc:title><dc:creator>Kalka</dc:creator></cp:coreProperties>")),
            ("ppt/presentation.xml".into(), format!("{XML}<p:presentation{SPACES}><p:sldMasterIdLst><p:sldMasterId id=\"2147483648\" r:id=\"rId1\"/></p:sldMasterIdLst><p:sldIdLst>{ids}</p:sldIdLst><p:sldSz cx=\"{w}\" cy=\"{h}\"/><p:notesSz cx=\"6858000\" cy=\"9144000\"/></p:presentation>")),
            ("ppt/_rels/presentation.xml.rels".into(), links(all)),
            ("ppt/slideMasters/slideMaster1.xml".into(), format!("{XML}<p:sldMaster{SPACES}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val=\"FFFFFF\"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>{TREE}</p:spTree></p:cSld><p:clrMap bg1=\"lt1\" tx1=\"dk1\" bg2=\"lt2\" tx2=\"dk2\" accent1=\"accent1\" accent2=\"accent2\" accent3=\"accent3\" accent4=\"accent4\" accent5=\"accent5\" accent6=\"accent6\" hlink=\"hlink\" folHlink=\"folHlink\"/><p:sldLayoutIdLst><p:sldLayoutId id=\"2147483649\" r:id=\"rId1\"/></p:sldLayoutIdLst></p:sldMaster>")),
            ("ppt/slideMasters/_rels/slideMaster1.xml.rels".into(), links([("slideLayout", "../slideLayouts/slideLayout1.xml".to_string()), ("theme", "../theme/theme1.xml".into())])),
            ("ppt/slideLayouts/slideLayout1.xml".into(), format!("{XML}<p:sldLayout{SPACES} type=\"blank\"><p:cSld name=\"Blank\"><p:spTree>{TREE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>")),
            ("ppt/slideLayouts/_rels/slideLayout1.xml.rels".into(), links([("slideMaster", "../slideMasters/slideMaster1.xml".to_string())])),
            ("ppt/theme/theme1.xml".into(), theme()),
        ]);
        // Some readers want the list of the parts first.
        z.add("[Content_Types].xml", types.as_bytes()).ok()?;
        for (name, text) in &files {
            z.add(name, text.as_bytes()).ok()?
        }
        for (i, (bytes, kind)) in self.media.iter().enumerate() {
            z.add(&format!("ppt/media/image{}.{kind}", i + 1), bytes).ok()?
        }
        Some(z.end().ok()?.0)
    }
}

impl Slide {
    fn named(&mut self, name: &str, says: &str) -> String {
        let id = self.next;
        self.next += 1;
        let mut n = String::new();
        escape_attr(&mut n, &clean(name));
        format!("<p:cNvPr id=\"{id}\" name=\"{}\"/>{says}<p:nvPr/>", n.replace('<', "&lt;"))
    }
    /// A box with a paint, a line and effects.
    fn form(&mut self, r: &Round, turn: Option<Turn>, at: &Place, fill: &str, line: &str, effects: &str) {
        let n = self.named(&at.name, "<p:cNvSpPr/>");
        let line = if line.is_empty() { "<a:ln><a:noFill/></a:ln>" } else { line };
        self.out.push_str(&format!("<p:sp><p:nvSpPr>{n}</p:nvSpPr><p:spPr>{}{}{fill}{line}{effects}</p:spPr></p:sp>", spot(r.rect, turn, at), geometry(r)))
    }
    fn stroke(&mut self, l: &Stroke, turn: Option<Turn>, at: &Place) {
        match l {
            Stroke::Around(r, e) => self.form(r, turn, at, "<a:noFill/>", &line(e, round_length(r), turn, at), ""),
            Stroke::Area(p, c, _) => self.path(p, turn, at, &solid(faded(*c, at.fade)), ""),
            Stroke::Side([a, b, c, d], e) => self.path(&[Seg::M(*a, *b), Seg::L(*c, *d)], turn, at, "<a:noFill/>", &line(e, (c - a).hypot(d - b), turn, at)),
        }
    }
    /// An outline. PowerPoint has one rule for what is inside, the even-odd one.
    fn path(&mut self, path: &[Seg], turn: Option<Turn>, at: &Place, fill: &str, line: &str) {
        let Some(r) = reach(path) else { return };
        let r = [r[0], r[1], r[2].max(0.01), r[3].max(0.01)];
        let n = self.named(&at.name, "<p:cNvSpPr/>");
        let line = if line.is_empty() { "<a:ln><a:noFill/></a:ln>" } else { line };
        self.out.push_str(&format!("<p:sp><p:nvSpPr>{n}</p:nvSpPr><p:spPr>{}{}{fill}{line}</p:spPr></p:sp>", spot(r, turn, at), custom(path, r)))
    }
    fn outline(&mut self, o: &Outline, turn: Option<Turn>, at: &Place) {
        // Straight on the slide: a drawing may slant or stretch its shapes.
        let whole = turn.map_or(o.turn, |t| then(&t, &o.turn));
        let path: Vec<Seg> = o.path.iter().map(|s| map_seg(s, &|x, y| on(&whole, x, y))).collect();
        let fade = at.fade * o.opacity;
        let fill = match &o.fill {
            None => "<a:noFill/>".into(),
            Some(Paint::Color(c)) => solid(faded(*c, fade)),
            Some(p) => {
                let t = then(&whole, &o.fill_turn);
                match (p, reach(&path)) {
                    (Paint::Linear { from, to, stops }, Some(r)) => {
                        let (a, b) = (on(&t, from[0], from[1]), on(&t, to[0], to[1]));
                        paint(&Paint::Linear { from: [a.0, a.1], to: [b.0, b.1], stops: stops.clone() }, r, fade)
                    }
                    (Paint::Radial { stops, .. }, _) => round_paint(stops, fade),
                    _ => "<a:noFill/>".into(),
                }
            }
        };
        let line = o.stroke.as_ref().filter(|p| p.width > 0.0).map_or(String::new(), |p| {
            let width = p.width * (whole[0] * whole[3] - whole[1] * whole[2]).abs().sqrt();
            let cap = ["flat", "rnd", "sq"][usize::from(p.cap.min(2))];
            let join = ["<a:miter lim=\"800000\"/>", "<a:round/>", "<a:bevel/>"][usize::from(p.join.min(2))];
            let dash = if p.dashes.iter().sum::<f32>() > 0.0 {
                let all: Vec<f32> = p.dashes.iter().chain(p.dashes.iter().take(p.dashes.len() % 2 * p.dashes.len())).map(|d| d / p.width).collect();
                format!("<a:custDash>{}</a:custDash>", all.as_chunks::<2>().0.iter().map(|[d, s]| format!("<a:ds d=\"{}\" sp=\"{}\"/>", units(d * 1e5), units(s * 1e5))).collect::<String>())
            } else {
                String::new()
            };
            format!("<a:ln w=\"{}\" cap=\"{cap}\">{}{dash}{join}</a:ln>", units(width * at.k), solid(faded(p.color, fade)))
        });
        self.path(&path, None, at, &fill, &line)
    }
    /// A picture of the file, all of it in a box but for the parts `sides` cut: left, top, right, bottom.
    fn picture(&mut self, media: usize, r: Rect, sides: Option<[f32; 4]>, form: &Round, turn: Option<Turn>, at: &Place) {
        let link = self.shows.iter().position(|m| *m == media).unwrap_or_else(|| {
            self.shows.push(media);
            self.shows.len() - 1
        }) + 2;
        let n = self.named(&at.name, "<p:cNvPicPr><a:picLocks noChangeAspect=\"1\"/></p:cNvPicPr>");
        let see = if at.fade < 1.0 { format!("><a:alphaModFix amt=\"{}\"/></a:blip>", units(at.fade * 1e5)) } else { "/>".into() };
        let sides = sides.filter(|s| s.iter().any(|v| *v > 1e-4)).map_or(String::new(), |s| {
            let [l, t, r, b] = s.map(|v| units(v.max(0.0) * 1e5));
            format!("<a:srcRect l=\"{l}\" t=\"{t}\" r=\"{r}\" b=\"{b}\"/>")
        });
        self.out.push_str(&format!("<p:pic><p:nvPicPr>{n}</p:nvPicPr><p:blipFill><a:blip r:embed=\"rId{link}\"{see}{sides}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>{}{}</p:spPr></p:pic>", spot(r, turn, at), geometry(form)))
    }

    /// Lines of one paragraph, each of one piece, in a box people can type in.
    fn text(&mut self, rows: &[Row], alone: bool, at: &Place) {
        let Some(first) = rows.first() else { return };
        let t = first.runs[0].0;
        let k = at.k * scale(t.turn);
        let widest = rows.iter().map(|l| l.right - l.left).fold(0.0, f32::max);
        let [bx, by, bw, bh] = t.inner;
        let within = first.left >= bx - 1.0 && first.left + widest <= bx + bw + 1.0;
        let block = if alone { t.inner } else if within { [first.left, by, bx + bw - first.left, bh] } else { [first.left, by, widest, bh] };
        // Where the layout broke a line because the next word had no room: the paragraph goes on.
        let broke: Vec<Option<f32>> = rows.windows(2).map(|w| {
            let need = (w[0].right - w[0].left) + w[0].size * 0.2 + w[1].first_word();
            (need > block[2] - 0.5 && rows.len() > 1).then_some(need)
        }).collect();
        let wraps = broke.iter().any(|b| b.is_some());
        let (left, right) = rows.iter().fold((f32::MAX, f32::MIN), |(a, b), l| (a.min(l.left), b.max(l.right)));
        let how = match t.align.as_str() {
            "center" | "-webkit-center" => "ctr",
            "right" | "-webkit-right" => "r",
            "end" if !t.from_right => "r",
            "start" | "" if t.from_right => "r",
            "justify" if wraps => "just",
            _ => "l",
        };
        let (mut x, mut w) = (left, right - left);
        if wraps {
            // Other programs measure letters a little otherwise: as far from breaking early as from breaking late.
            let least = broke.iter().flatten().copied().fold(f32::MAX, f32::min);
            let room = if how == "just" || least < widest { block[2].max(widest) } else { (widest + least) / 2.0 };
            (x, w) = match how {
                "ctr" => (block[0] + block[2] / 2.0 - room / 2.0, room),
                "r" => (block[0] + block[2] - room, room),
                _ => (left.min(block[0].max(left - 1.0)), room),
            }
        }
        // One line has the height its font gives it; more have the one of the page.
        let n = rows.len();
        let pitch = if n > 1 { (rows[n - 1].base - first.base) / (n - 1) as f32 } else { 0.0 };
        let (up, down) = (first.up, first.down);
        let top = if n > 1 { first.base - (pitch - down) } else { first.base - up };
        let h = if n > 1 { pitch * n as f32 } else { up + down };
        let spacing = if n > 1 { format!("<a:lnSpc><a:spcPts val=\"{}\"/></a:lnSpc>", units(pitch * k / POINT)) } else { String::new() };
        let mut body = String::new();
        for (i, l) in rows.iter().enumerate() {
            let mut style = String::new();
            let mut before: Option<&Text> = None;
            for (j, (t, fade)) in l.runs.iter().enumerate() {
                let mut said = t.run.text.split(['\n', '\r', '\t']).collect::<Vec<_>>().join(" ");
                if j == 0 {
                    said = said.trim_start().into()
                }
                if j + 1 == l.runs.len() {
                    said.truncate(said.trim_end().len())
                }
                // A space between two elements may be in neither.
                if let Some(b) = before
                    && (t.run.rect[0] - b.run.rect[0] - b.run.rect[2]).max(b.run.rect[0] - t.run.rect[0] - t.run.rect[2]) > t.run.size * 0.12
                    && !b.run.text.ends_with(char::is_whitespace)
                    && !said.starts_with(char::is_whitespace)
                {
                    said.insert(0, ' ')
                }
                before = Some(t);
                style = look(t, l, k, *fade);
                body.push_str(&format!("<a:r><a:rPr{style}</a:rPr><a:t>{}</a:t></a:r>", told(&said)))
            }
            match broke.get(i) {
                Some(Some(_)) => body.push_str(&format!("<a:r><a:rPr{style}</a:rPr><a:t> </a:t></a:r>")),
                Some(None) => body.push_str(&format!("<a:br><a:rPr{style}</a:rPr></a:br>")),
                None => {}
            }
        }
        let n = self.named(&at.name, "<p:cNvSpPr txBox=\"1\"/>");
        let way = if t.from_right { " rtl=\"1\"" } else { "" };
        self.out.push_str(&format!(
            "<p:sp><p:nvSpPr>{n}</p:nvSpPr><p:spPr>{}<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap=\"{}\" lIns=\"0\" tIns=\"0\" rIns=\"0\" bIns=\"0\" rtlCol=\"0\" anchor=\"t\"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn=\"{how}\"{way}>{spacing}</a:pPr>{body}</a:p></p:txBody></p:sp>",
            spot([x, top, w, h], t.turn, at),
            if wraps { "square" } else { "none" }
        ))
    }
}

/// A line of a paragraph, or the part of it that nothing else is in the middle of.
struct Row<'t> {
    /// The words, and how much what is around them lets through.
    runs: Vec<(&'t Text, f32)>,
    left: f32,
    right: f32,
    base: f32,
    size: f32,
    /// What the font has over and under the base line.
    up: f32,
    down: f32,
}
impl Row<'_> {
    fn first_word(&self) -> f32 {
        let letters = self.runs.iter().flat_map(|t| &t.0.run.letters);
        letters.skip_while(|l| l.text.trim().is_empty()).take_while(|l| l.text.is_empty() || !l.text.trim().is_empty()).map(|l| l.advance).sum()
    }
}
/// Which paragraph a run of words is of, when it is of one.
fn paragraph(p: &Part) -> Option<(usize, [u32; 4])> {
    match p {
        // A turned one is known by its turn too.
        Part::Text(t) if t.run.shape.is_empty() && !t.run.letters.is_empty() => Some((t.block, t.turn.map_or([0; 4], |t| [t[0], t[1], t[4], t[5]].map(f32::to_bits)))),
        _ => None,
    }
}
/// The lines, from the top. Words come in the order they are painted: those of an element inside come first.
fn lines<'t>(runs: &[(&'t Text, f32)]) -> Vec<Vec<Row<'t>>> {
    let mut lines: Vec<(f32, f32, Vec<(&Text, f32)>)> = vec![];
    for t in runs {
        let (base, size) = (t.0.run.baseline, t.0.run.size);
        match lines.iter_mut().find(|l| (l.0 - base).abs() < l.1.max(size) * 0.5) {
            Some(l) => {
                if size > l.1 {
                    (l.0, l.1) = (base, size)
                }
                l.2.push(*t)
            }
            None => lines.push((base, size, vec![*t])),
        }
    }
    lines.sort_by(|a, b| a.0.total_cmp(&b.0));
    let line = |(base, size, mut runs): (f32, f32, Vec<(&'t Text, f32)>)| {
        runs.sort_by(|a, b| a.0.run.rect[0].total_cmp(&b.0.run.rect[0]));
        let mut out: Vec<Row> = vec![];
        for (t, fade) in runs {
            let [x, y, w, h] = t.run.rect;
            // Words of a paragraph pushed apart are still one line.
            let far = size * if t.justified { 3.0 } else { 0.45 };
            match out.last_mut() {
                Some(l) if x - l.right <= far => {
                    l.runs.push((t, fade));
                    l.right = l.right.max(x + w)
                }
                _ => out.push(Row { runs: vec![(t, fade)], left: x, right: x + w, base, size, up: 0.0, down: 0.0 }),
            }
            if let Some(l) = out.last_mut()
                && t.run.size == size
            {
                (l.up, l.down) = ((t.run.baseline - y).max(0.0), (y + h - t.run.baseline).max(0.0))
            }
        }
        for l in &mut out {
            if l.up == 0.0 {
                (l.up, l.down) = (size, size * 0.25)
            }
            // People type from the right there.
            if l.runs[0].0.from_right {
                l.runs.reverse()
            }
        }
        out
    };
    lines.into_iter().map(line).collect()
}
/// What goes in one box: lines that start at the same place. Those beside a picture, or of another column, are
/// boxes of their own.
fn columns(rows: Vec<Vec<Row>>) -> Vec<Vec<Row>> {
    let straight = |r: &Row| {
        let t = r.runs[0].0;
        matches!(t.align.as_str(), "left" | "justify" | "-webkit-left") || matches!(t.align.as_str(), "start" | "") && !t.from_right
    };
    if rows.iter().all(|r| r.len() == 1 && !straight(&r[0])) {
        return vec![rows.into_iter().flatten().collect()];
    }
    let mut out: Vec<Vec<Row>> = vec![];
    for r in rows.into_iter().flatten() {
        match out.iter_mut().find(|c| (c[0].left - r.left).abs() < 1.0 && c.last().is_some_and(|l| r.base - l.base < l.size.max(r.size) * 3.0)) {
            Some(c) => c.push(r),
            None => out.push(vec![r]),
        }
    }
    out
}

/// How a run of words looks, but for the end of its tag.
fn look(t: &Text, l: &Row, k: f32, fade: f32) -> String {
    let r = &t.run;
    let off = (l.base - r.baseline) / l.size;
    let mut size = r.size;
    let mut says = String::new();
    if off.abs() > 0.04 {
        // PowerPoint makes what is up or down two thirds as large.
        size *= 1.5;
        says.push_str(&format!(" baseline=\"{}\"", units(off * 1e5)))
    }
    if r.weight >= 600.0 {
        says.push_str(" b=\"1\"")
    }
    if r.italic {
        says.push_str(" i=\"1\"")
    }
    if r.underline.is_some() {
        says.push_str(" u=\"sng\"")
    }
    if r.strike.is_some() {
        says.push_str(" strike=\"sngStrike\"")
    }
    if r.letter_spacing != 0.0 {
        says.push_str(&format!(" spc=\"{}\"", units(r.letter_spacing * k / POINT)))
    }
    let mut face = String::new();
    let family = if r.family.is_empty() { list(&t.family).next().map_or(String::new(), |f| unquoted(f).to_string()) } else { r.family.clone() };
    escape_attr(&mut face, &clean(&family).replace('<', ""));
    let fill = match &t.fill {
        Some(p) => paint(p, t.inner, fade),
        None => solid(faded(rgba(r.color), fade)),
    };
    let shadow = t.shadows.first().map_or(String::new(), |s| shade("outerShdw", s, None, &Place { k, x: 0.0, y: 0.0, fade, name: "".into() }));
    format!(" lang=\"en-US\" sz=\"{}\"{says} dirty=\"0\">{fill}{shadow}<a:latin typeface=\"{face}\"/><a:ea typeface=\"{face}\"/><a:cs typeface=\"{face}\"/>", units((size * k / POINT).clamp(100.0, 400_000.0)))
}

/// How much larger what is turned is. Only straight turns get here.
fn scale(t: Option<Turn>) -> f32 {
    t.map_or(1.0, |t| t[0].hypot(t[1]))
}
fn units(v: f32) -> String {
    if v.is_finite() { format!("{}", v.round() as i64) } else { "0".into() }
}
fn faded(c: Rgba, by: f32) -> Rgba {
    c.with_alpha(c.a * by)
}
/// What XML can hold.
fn clean(s: &str) -> String {
    s.chars().filter(|c| *c >= ' ' && !matches!(c, '\u{FFFE}' | '\u{FFFF}')).collect()
}
fn told(s: &str) -> String {
    let mut out = String::new();
    escape_text(&mut out, &clean(s));
    out
}
/// Where a box is on the slide; PowerPoint turns it around its middle.
fn spot([x, y, w, h]: Rect, turn: Option<Turn>, at: &Place) -> String {
    let z = scale(turn);
    let (cx, cy) = turn.map_or((x + w / 2.0, y + h / 2.0), |t| on(&t, x + w / 2.0, y + h / 2.0));
    let (w, h) = (w * z, h * z);
    let rot = turn.map(|t| t[1].atan2(t[0]).to_degrees().rem_euclid(360.0)).filter(|a| *a > 0.001).map_or(String::new(), |a| format!(" rot=\"{}\"", units(a * 60000.0)));
    format!("<a:xfrm{rot}><a:off x=\"{}\" y=\"{}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm>", units((cx - w / 2.0) * at.k + at.x), units((cy - h / 2.0) * at.k + at.y), units((w * at.k).max(1.0)), units((h * at.k).max(1.0)))
}
/// The form of a box: one PowerPoint has a handle for when it can.
fn geometry(r: &Round) -> String {
    let [_, _, w, h] = r.rect;
    let near = |a: f32, b: f32| (a - b).abs() < 0.1;
    if r.is_square() {
        return "<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom>".into();
    }
    if r.radii.iter().all(|c| near(c[0], w / 2.0) && near(c[1], h / 2.0)) {
        return "<a:prstGeom prst=\"ellipse\"><a:avLst/></a:prstGeom>".into();
    }
    let one = r.radii[0][0];
    if r.radii.iter().flatten().all(|c| near(*c, one)) {
        return format!("<a:prstGeom prst=\"roundRect\"><a:avLst><a:gd name=\"adj\" fmla=\"val {}\"/></a:avLst></a:prstGeom>", units((one / w.min(h).max(0.01)).min(0.5) * 1e5));
    }
    custom(&r.path(), r.rect)
}
/// Any outline, in a box a thousand times finer than the page.
fn custom(path: &[Seg], [x, y, w, h]: Rect) -> String {
    let p = |a: f32, b: f32| format!("<a:pt x=\"{}\" y=\"{}\"/>", units((a - x) * 1000.0), units((b - y) * 1000.0));
    let mut out = String::new();
    for s in plain(path).iter() {
        out.push_str(&match *s {
            Seg::M(a, b) => format!("<a:moveTo>{}</a:moveTo>", p(a, b)),
            Seg::L(a, b) => format!("<a:lnTo>{}</a:lnTo>", p(a, b)),
            Seg::Q(a, b, c, d) | Seg::K(a, b, _, c, d) => format!("<a:quadBezTo>{}{}</a:quadBezTo>", p(a, b), p(c, d)),
            Seg::C(a, b, c, d, e, f) => format!("<a:cubicBezTo>{}{}{}</a:cubicBezTo>", p(a, b), p(c, d), p(e, f)),
            Seg::Z => "<a:close/>".into(),
        })
    }
    format!("<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l=\"0\" t=\"0\" r=\"r\" b=\"b\"/><a:pathLst><a:path w=\"{}\" h=\"{}\">{out}</a:path></a:pathLst></a:custGeom>", units((w * 1000.0).max(1.0)), units((h * 1000.0).max(1.0)))
}
/// The box around an outline, its handles included.
fn reach(path: &[Seg]) -> Option<Rect> {
    let mut b = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
    let mut add = |x: f32, y: f32| b = [b[0].min(x), b[1].min(y), b[2].max(x), b[3].max(y)];
    for s in path {
        match *s {
            Seg::M(x, y) | Seg::L(x, y) => add(x, y),
            Seg::Q(a, b, x, y) | Seg::K(a, b, _, x, y) => {
                add(a, b);
                add(x, y)
            }
            Seg::C(a, b, c, d, x, y) => {
                add(a, b);
                add(c, d);
                add(x, y)
            }
            Seg::Z => {}
        }
    }
    (b[0] <= b[2]).then(|| [b[0], b[1], b[2] - b[0], b[3] - b[1]])
}

fn ink(c: Rgba) -> String {
    let [r, g, b] = [c.r, c.g, c.b].map(|v| (v * 255.0).round() as u8);
    let see = if c.a < 1.0 { format!("<a:alpha val=\"{}\"/>", units(c.a * 1e5)) } else { String::new() };
    format!("<a:srgbClr val=\"{r:02X}{g:02X}{b:02X}\">{see}</a:srgbClr>")
}
fn solid(c: Rgba) -> String {
    format!("<a:solidFill>{}</a:solidFill>", ink(c))
}
fn colors(stops: &[Stop], fade: f32) -> String {
    stops.iter().map(|(at, c)| format!("<a:gs pos=\"{}\">{}</a:gs>", units(at.clamp(0.0, 1.0) * 1e5), ink(faded(*c, fade)))).collect()
}
fn round_paint(stops: &[Stop], fade: f32) -> String {
    format!("<a:gradFill rotWithShape=\"1\"><a:gsLst>{}</a:gsLst><a:path path=\"circle\"><a:fillToRect l=\"50000\" t=\"50000\" r=\"50000\" b=\"50000\"/></a:path></a:gradFill>", colors(stops, fade))
}
/// What a box is filled with. A line of colours goes from corner to corner there, as it does in CSS.
fn paint(p: &Paint, [x, y, w, h]: Rect, fade: f32) -> String {
    match p {
        Paint::Color(c) => solid(faded(*c, fade)),
        Paint::Linear { from, to, stops } => {
            let (dx, dy) = (to[0] - from[0], to[1] - from[1]);
            let length = dx.hypot(dy);
            if length <= 0.0 {
                return stops.last().map_or(String::new(), |s| solid(faded(s.1, fade)));
            }
            let (ux, uy) = (dx / length, dy / length);
            let whole = (w * ux).abs() + (h * uy).abs();
            let start = (x + w / 2.0) * ux + (y + h / 2.0) * uy - whole / 2.0;
            let first = from[0] * ux + from[1] * uy;
            let all: Vec<Stop> = stops.iter().map(|(at, c)| ((first + at * length - start) / whole.max(0.01), *c)).collect();
            format!("<a:gradFill rotWithShape=\"1\"><a:gsLst>{}</a:gsLst><a:lin ang=\"{}\" scaled=\"0\"/></a:gradFill>", colors(&within(&all), fade), units(uy.atan2(ux).to_degrees().rem_euclid(360.0) * 60000.0))
        }
        Paint::Radial { stops, .. } => round_paint(stops, fade),
        Paint::Image(_) => "<a:noFill/>".into(),
    }
}
/// The stops from 0 to 1, with what the others give at the two ends.
fn within(stops: &[Stop]) -> Vec<Stop> {
    let at = |t: f32| {
        let i = stops.partition_point(|s| s.0 <= t);
        match (i.checked_sub(1).map(|i| stops[i]), stops.get(i)) {
            (Some(a), Some(b)) => {
                let k = (t - a.0) / (b.0 - a.0).max(1e-6);
                let m = |p: f32, q: f32| p + (q - p) * k;
                Rgba { r: m(a.1.r, b.1.r), g: m(a.1.g, b.1.g), b: m(a.1.b, b.1.b), a: m(a.1.a, b.1.a) }
            }
            (Some(a), None) => a.1,
            (None, Some(b)) => b.1,
            _ => Rgba::of(0),
        }
    };
    let inner = stops.iter().filter(|s| s.0 > 0.0 && s.0 < 1.0).copied();
    std::iter::once((0.0, at(0.0))).chain(inner).chain([(1.0, at(1.0))]).collect()
}
fn line(e: &Edge, length: f32, turn: Option<Turn>, at: &Place) -> String {
    let dash = dashes(e, length).map_or(String::new(), |(d, g)| {
        // A dot is as long as it is wide here, its round ends included.
        let w = e.width.max(0.01);
        let (d, g) = if d == 0.0 { (0.01, g / w) } else { (d / w, g / w) };
        format!("<a:custDash><a:ds d=\"{}\" sp=\"{}\"/></a:custDash>", units(d * 1e5), units(g * 1e5))
    });
    let cap = if e.line == Line::Dotted { " cap=\"rnd\"" } else { "" };
    format!("<a:ln w=\"{}\"{cap}>{}{dash}<a:miter lim=\"800000\"/></a:ln>", units(e.width * scale(turn) * at.k), solid(faded(e.color.0, at.fade)))
}
fn shade(kind: &str, w: &Shadow, turn: Option<Turn>, at: &Place) -> String {
    let k = at.k * scale(turn);
    let more = if kind == "outerShdw" { " algn=\"ctr\" rotWithShape=\"0\"" } else { "" };
    format!(
        "<a:effectLst><a:{kind} blurRad=\"{}\" dist=\"{}\" dir=\"{}\"{more}>{}</a:{kind}></a:effectLst>",
        units(w.blur * k),
        units(w.x.hypot(w.y) * k),
        units((w.y.atan2(w.x) + turn.map_or(0.0, |t| t[1].atan2(t[0]))).to_degrees().rem_euclid(360.0) * 60000.0),
        ink(faded(w.color, at.fade))
    )
}

fn links(all: impl IntoIterator<Item = (&'static str, String)>) -> String {
    let mut out = format!("{XML}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">");
    for (i, (kind, to)) in all.into_iter().enumerate() {
        let kind = if kind.starts_with("http") { kind.to_string() } else { format!("{LINKS}{kind}") };
        out.push_str(&format!("<Relationship Id=\"rId{}\" Type=\"{kind}\" Target=\"{to}\"/>", i + 1))
    }
    out + "</Relationships>"
}
/// The colours and fonts a presentation must have; the slides say their own.
fn theme() -> String {
    let colors: String = [("dk1", "000000"), ("lt1", "FFFFFF"), ("dk2", "1F2937"), ("lt2", "F3F4F6"), ("accent1", "2563EB"), ("accent2", "F97316"), ("accent3", "9CA3AF"), ("accent4", "FACC15"), ("accent5", "38BDF8"), ("accent6", "22C55E"), ("hlink", "2563EB"), ("folHlink", "7C3AED")]
        .iter()
        .map(|(n, c)| format!("<a:{n}><a:srgbClr val=\"{c}\"/></a:{n}>"))
        .collect();
    let font = "<a:latin typeface=\"Arial\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/>";
    let fill = "<a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill>".repeat(3);
    let line = "<a:ln w=\"6350\"><a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill></a:ln>".repeat(3);
    let effect = "<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3);
    format!("{XML}<a:theme xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" name=\"Kalka\"><a:themeElements><a:clrScheme name=\"Kalka\">{colors}</a:clrScheme><a:fontScheme name=\"Kalka\"><a:majorFont>{font}</a:majorFont><a:minorFont>{font}</a:minorFont></a:fontScheme><a:fmtScheme name=\"Kalka\"><a:fillStyleLst>{fill}</a:fillStyleLst><a:lnStyleLst>{line}</a:lnStyleLst><a:effectStyleLst>{effect}</a:effectStyleLst><a:bgFillStyleLst>{fill}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>")
}
