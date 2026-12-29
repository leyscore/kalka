// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! PDF: a page a layer. Shapes stay shapes and words stay words, in the document's own fonts: each letter is
//! drawn from its outline, so that a file never lacks a font, and says what it stands for, so that a reader
//! can copy it. Soft shadows, and what PDF has no word for, are pictures.
use crate::ground::{Image, Paint, Rect, Stop};
use crate::look::Paper;
use crate::outline::{Outline, SAME, outlines, then};
use crate::picture::Bitmap;
use crate::scene::*;
use crate::soft::soft;
use crate::svg::{dashes, rgba, round_length};
use kalka_style::Rgba;
use kalka_style::value::show;
use moteur::{Forme, Page, Seg};
use std::collections::HashMap;
use std::rc::Rc;

/// Objects that are known before the rest: the catalog, the list of pages, what pages use, the title.
const FIRST: usize = 4;
/// A box around anything a page draws.
const ALL: &str = "[-100000 -100000 100000 100000]";
/// The most a page may measure on a side.
const MOST: f32 = 14_400.0;

pub(crate) struct Pdf<'a, 'b> {
    paper: &'b Paper<'a>,
    /// Object 1 is the first.
    objects: Vec<Vec<u8>>,
    pages: Vec<usize>,
    /// What the pages name: `/G3`, `/X12`, `/S5`, each as `/G3 12 0 R` or its own words.
    states: Vec<String>,
    drawn: Vec<usize>,
    shades: Vec<usize>,
    letters: Vec<Glyph>,
    known: HashMap<(usize, u32, u32, String), usize>,
    images: HashMap<*const Image, (usize, Rc<Image>)>,
    /// Which page the numbers of the fonts are of.
    book: usize,
    /// What is being written.
    out: String,
}
/// A letter of a font of the file.
struct Glyph {
    object: usize,
    /// In thousandths of the size.
    wide: f32,
    says: String,
}

impl<'a, 'b> Pdf<'a, 'b> {
    pub fn new(paper: &'b Paper<'a>) -> Self {
        Pdf { paper, objects: vec![vec![]; FIRST], pages: vec![], states: vec![], drawn: vec![], shades: vec![], letters: vec![], known: HashMap::new(), images: HashMap::new(), book: 0, out: String::new() }
    }

    /// Adds a page of this size that shows `parts`.
    pub fn page(&mut self, page: &Page, parts: &[Part], w: f32, h: f32) {
        self.book += 1;
        self.out.clear();
        let k = (MOST / w.max(h)).min(1.0);
        // Down is down, as on the canvas.
        self.say(&format!("{} 0 0 {} 0 {} cm", num(k), num(-k), num(h * k)));
        self.parts(page, parts);
        let body = std::mem::take(&mut self.out);
        let content = self.stream("", body.as_bytes());
        let one = self.add(format!("<</Type/Page/Parent 2 0 R/MediaBox[0 0 {} {}]/Resources 3 0 R/Group<</S/Transparency/CS/DeviceRGB>>/Contents {content} 0 R>>", num(w * k), num(h * k)));
        self.pages.push(one)
    }

    /// The file.
    pub fn done(mut self, title: &str) -> Vec<u8> {
        let fonts = self.fonts();
        let list = |k: char, all: &[usize]| all.iter().map(|o| format!("/{k}{o} {o} 0 R")).collect::<String>();
        let states: String = self.states.iter().enumerate().map(|(i, s)| format!("/G{i}<<{s}>>")).collect();
        self.objects[0] = b"<</Type/Catalog/Pages 2 0 R>>".to_vec();
        self.objects[1] = format!("<</Type/Pages/Count {}/Kids[{}]>>", self.pages.len(), self.pages.iter().map(|p| format!("{p} 0 R ")).collect::<String>()).into_bytes();
        self.objects[2] = format!("<</Font<<{fonts}>>/ExtGState<<{states}>>/XObject<<{}>>/Shading<<{}>>>>", list('X', &self.drawn), list('S', &self.shades)).into_bytes();
        self.objects[3] = format!("<</Title{}/Creator(Kalka)>>", words16(title)).into_bytes();
        // The second line tells programs that the file is not text.
        let mut out = b"%PDF-1.7\n%\xE2\xE3\xCF\xD3\n".to_vec();
        let mut at = vec![];
        for (i, o) in self.objects.iter().enumerate() {
            at.push(out.len());
            out.extend(format!("{} 0 obj\n", i + 1).bytes());
            out.extend(o);
            out.extend(b"\nendobj\n")
        }
        let table = out.len();
        out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", at.len() + 1).bytes());
        for a in &at {
            out.extend(format!("{a:010} 00000 n \n").bytes())
        }
        out.extend(format!("trailer\n<</Size {}/Root 1 0 R/Info 4 0 R>>\nstartxref\n{table}\n%%EOF\n", at.len() + 1).bytes());
        out
    }

    fn say(&mut self, s: &str) {
        self.out.push_str(s);
        self.out.push('\n')
    }
    fn add(&mut self, o: impl Into<Vec<u8>>) -> usize {
        self.objects.push(o.into());
        self.objects.len()
    }
    fn stream(&mut self, says: &str, data: &[u8]) -> usize {
        let small = miniz_oxide::deflate::compress_to_vec_zlib(data, 6);
        let (data, how) = if small.len() < data.len() { (&small[..], "/Filter/FlateDecode") } else { (data, "") };
        self.raw_stream(&format!("{says}{how}"), data)
    }
    fn raw_stream(&mut self, says: &str, data: &[u8]) -> usize {
        let mut o = format!("<<{says}/Length {}>>\nstream\n", data.len()).into_bytes();
        o.extend(data);
        o.extend(b"\nendstream");
        self.add(o)
    }
    /// `/G2 gs`: a state of the page, made once.
    fn state(&mut self, s: String) {
        let i = self.states.iter().position(|x| *x == s).unwrap_or_else(|| {
            self.states.push(s);
            self.states.len() - 1
        });
        self.say(&format!("/G{i} gs"))
    }
    fn alpha(&mut self, a: f32) {
        if a < 1.0 {
            let a = show(a, 3);
            self.state(format!("/ca {a}/CA {a}"))
        }
    }
    /// What `f` draws, as one thing; its name is `/X` and the number.
    fn form(&mut self, says: &str, f: impl FnOnce(&mut Self)) -> usize {
        let before = std::mem::take(&mut self.out);
        f(self);
        let body = std::mem::replace(&mut self.out, before);
        let o = self.stream(&format!("/Type/XObject/Subtype/Form/BBox{ALL}/Resources 3 0 R{says}"), body.as_bytes());
        self.drawn.push(o);
        o
    }

    fn parts(&mut self, page: &Page, parts: &[Part]) {
        for p in parts {
            self.say("q");
            match p {
                Part::Group(g) => self.group(page, g),
                Part::Shape(s) => self.shape(s),
                Part::Photo(p) => {
                    self.turn(p.turn);
                    self.cut(&Path::Round(p.inside));
                    self.image(&p.image, p.rect)
                }
                Part::Shot(s) => self.shot(&s.picture, s.rect),
                Part::Text(t) => self.text(page, t),
                Part::Drawing(d) => self.drawing(page, d),
            }
            self.say("Q")
        }
    }
    fn group(&mut self, page: &Page, g: &Group) {
        if let Some(c) = &g.cut {
            self.turned_cut(c)
        }
        if g.opacity >= 1.0 && g.blend.is_empty() {
            return self.parts(page, &g.parts);
        }
        let x = self.form("/Group<</S/Transparency/CS/DeviceRGB/I true>>", |s| s.parts(page, &g.parts));
        self.alpha(g.opacity);
        if !g.blend.is_empty() {
            // `color-dodge` is `ColorDodge` here.
            let name: String = g.blend.split('-').map(|w| w[..1].to_uppercase() + &w[1..]).collect();
            if name != "PlusLighter" {
                self.state(format!("/BM/{name}"))
            }
        }
        self.say(&format!("/X{x} Do"))
    }
    fn turn(&mut self, t: Option<Turn>) {
        if let Some(t) = t {
            self.say(&format!("{} cm", t.map(num).join(" ")))
        }
    }
    fn cut(&mut self, p: &Path) {
        match p {
            Path::Round(r) => {
                self.box_path(r);
                self.say("W n")
            }
            Path::Lines(s, even) => {
                self.path(s);
                self.say(if *even { "W* n" } else { "W n" })
            }
        }
    }
    fn turned_cut(&mut self, c: &Cut) {
        match (c.turn, &c.path) {
            (None, p) => self.cut(p),
            (Some(t), p) => {
                // What is cut stands straight: only the outline is turned.
                let (s, even) = match p {
                    Path::Round(r) => (r.path(), false),
                    Path::Lines(s, even) => (s.clone(), *even),
                };
                self.cut(&Path::Lines(s.iter().map(|s| map_seg(s, &|x, y| on(&t, x, y))).collect(), even))
            }
        }
    }
    fn box_path(&mut self, r: &Round) {
        if r.is_square() { self.say(&format!("{} re", r.rect.map(num).join(" "))) } else { self.path(&r.path()) }
    }
    fn path(&mut self, all: &[Seg]) {
        let s = path(all);
        self.say(&s)
    }
    fn color(&mut self, c: Rgba, line: bool) {
        self.alpha(c.a);
        self.say(&format!("{} {} {} {}", show(c.r, 4), show(c.g, 4), show(c.b, 4), if line { "RG" } else { "rg" }))
    }

    fn shape(&mut self, s: &Shape) {
        self.turn(s.turn);
        let full = s.is_full();
        for w in s.shadows.iter().rev() {
            let cast = s.round.grown(w.spread).moved(w.x, w.y);
            self.say("q");
            if !full {
                let far = grown(union(cast.rect, s.round.rect), w.blur * 2.0 + 2.0);
                self.cut(&Path::Lines([square(far), s.round.path()].concat(), true))
            }
            if w.blur > 0.0 {
                self.soft(&cast.path(), grown(cast.rect, w.blur * 1.5 + 1.0), w.blur, false, w.color)
            } else {
                self.color(w.color, false);
                self.box_path(&cast);
                self.say("f")
            }
            self.say("Q")
        }
        for f in &s.fills {
            self.say("q");
            self.fill(f);
            self.say("Q")
        }
        for w in s.inner.iter().rev() {
            let inside = s.round.less(s.border.map(|e| e.width));
            let light = inside.grown(-w.spread).moved(w.x, w.y);
            self.say("q");
            self.cut(&Path::Round(inside));
            if w.blur > 0.0 {
                self.soft(&light.path(), grown(inside.rect, 1.0), w.blur, true, w.color)
            } else {
                self.color(w.color, false);
                self.path(&[square(grown(union(inside.rect, light.rect), 10.0)), light.path()].concat());
                self.say("f*")
            }
            self.say("Q")
        }
        let outline = s.outline.map(|(e, by)| strokes(&s.round.grown(by + e.width), &[e; 4])).unwrap_or_default();
        for l in strokes(&s.round, &s.border).iter().chain(&outline) {
            self.say("q");
            self.stroke(l);
            self.say("Q")
        }
    }
    /// A colour through a soft picture of an outline.
    fn soft(&mut self, path: &[Seg], area: Rect, blur: f32, inside_out: bool, c: Rgba) {
        let Some(s) = soft(path, area, blur, inside_out) else { return };
        let mask = self.stream(&format!("/Type/XObject/Subtype/Image/Width {}/Height {}/ColorSpace/DeviceGray/BitsPerComponent 8/Interpolate true", s.w, s.h), &s.alpha);
        let rgb = [c.r, c.g, c.b].map(|v| (v * 255.0).round() as u8);
        let x = self.stream(&format!("/Type/XObject/Subtype/Image/Width 1/Height 1/ColorSpace/DeviceRGB/BitsPerComponent 8/SMask {mask} 0 R"), &rgb);
        self.drawn.push(x);
        self.alpha(c.a);
        self.stamp(x, s.rect)
    }
    fn stamp(&mut self, x: usize, [a, b, w, h]: Rect) {
        self.say(&format!("{} 0 0 {} {} {} cm /X{x} Do", num(w), num(-h), num(a), num(b + h)))
    }
    fn stroke(&mut self, s: &Stroke) {
        match s {
            Stroke::Around(r, e) => {
                self.color(e.color.0, true);
                self.line(e, round_length(r));
                self.box_path(r);
                self.say("S")
            }
            Stroke::Area(p, c, wedge) => {
                if let Some(w) = wedge {
                    self.cut(&Path::Lines(w.clone(), false))
                }
                self.color(*c, false);
                self.path(p);
                self.say("f*")
            }
            Stroke::Side([a, b, c, d], e) => {
                self.color(e.color.0, true);
                self.line(e, (c - a).hypot(d - b));
                self.say(&format!("{} {} m {} {} l S", num(*a), num(*b), num(*c), num(*d)))
            }
        }
    }
    fn line(&mut self, e: &Edge, length: f32) {
        self.say(&format!("{} w", num(e.width)));
        if let Some((d, g)) = dashes(e, length) {
            // A dot is a dash of no length with a round end.
            let (cap, from) = if d == 0.0 { (1, g - e.width / 2.0) } else { (0, 0.0) };
            self.say(&format!("{cap} J [{} {}] {} d", num(d), num(g), num(from)))
        }
    }

    fn fill(&mut self, f: &Fill) {
        if let (Paint::Color(c), [false, false]) = (&f.paint, f.again) {
            self.color(*c, false);
            self.box_path(&f.inside);
            return self.say("f");
        }
        self.cut(&Path::Round(f.inside));
        if f.again == [false; 2] {
            return self.tile(f);
        }
        // A row of tiles, then the rows.
        let [x, y, w, h] = f.tile;
        let [bx, by, bw, bh] = f.inside.rect;
        let times = |again: bool, at: f32, size: f32, from: f32, room: f32| if again { (((from - at) / size).floor() as i32, ((from + room - at) / size).ceil() as i32) } else { (0, 1) };
        let (across, down) = (times(f.again[0], x, w, bx, bw), times(f.again[1], y, h, by, bh));
        let one = self.form("", |s| {
            s.cut(&Path::Round(Round { rect: f.tile, ..Round::default() }));
            s.tile(f)
        });
        let row = self.form("", |s| {
            for i in across.0..across.1 {
                s.say(&format!("q 1 0 0 1 {} 0 cm /X{one} Do Q", num(i as f32 * w)))
            }
        });
        for i in down.0..down.1 {
            self.say(&format!("q 1 0 0 1 0 {} cm /X{row} Do Q", num(i as f32 * h)))
        }
    }
    fn tile(&mut self, f: &Fill) {
        match &f.paint {
            Paint::Image(i) => self.image(i, f.tile),
            p => {
                self.cut(&Path::Round(Round { rect: f.tile, ..Round::default() }));
                self.paint(p)
            }
        }
    }
    /// Covers what is cut out with a paint.
    fn paint(&mut self, p: &Paint) {
        let (stops, geometry) = match p {
            Paint::Color(c) => {
                self.color(*c, false);
                return self.say(&format!("{} re f", [-1e5, -1e5, 2e5, 2e5].map(num).join(" ")));
            }
            Paint::Image(_) => return,
            Paint::Linear { from, to, stops } => (stops, format!("/ShadingType 2/Coords[{} {} {} {}]", num(from[0]), num(from[1]), num(to[0]), num(to[1]))),
            Paint::Radial { at, radii, stops } => {
                self.say(&format!("{} 0 0 {} {} {} cm", num(radii[0]), num(radii[1]), num(at[0]), num(at[1])));
                (stops, "/ShadingType 3/Coords[0 0 0 0 0 1]".into())
            }
        };
        let shade = |s: &mut Self, space: &str, of: &dyn Fn(&Rgba) -> String| {
            let f = function(stops, of);
            let o = s.add(format!("<<{geometry}/ColorSpace/{space}/Extend[true true]/Function {f}>>"));
            s.shades.push(o);
            o
        };
        let first = stops.first().map_or(1.0, |s| s.1.a);
        if stops.iter().all(|s| s.1.a == first) {
            self.alpha(first)
        } else {
            // How clear it is goes along as a grey gradient.
            let grey = shade(self, "DeviceGray", &|c| show(c.a, 4));
            let mask = self.form("/Group<</S/Transparency/CS/DeviceGray>>", |s| s.say(&format!("/S{grey} sh")));
            self.state(format!("/SMask<</S/Luminosity/G {mask} 0 R>>"))
        }
        let o = shade(self, "DeviceRGB", &|c| format!("{} {} {}", show(c.r, 4), show(c.g, 4), show(c.b, 4)));
        self.say(&format!("/S{o} sh"))
    }

    fn image(&mut self, i: &Rc<Image>, r: Rect) {
        let x = match self.images.get(&Rc::as_ptr(i)) {
            Some(x) => x.0,
            None => {
                let Some(x) = self.read(i) else { return };
                self.images.insert(Rc::as_ptr(i), (x, i.clone()));
                x
            }
        };
        self.stamp(x, r)
    }
    fn read(&mut self, i: &Image) -> Option<usize> {
        use image::ImageDecoder;
        let mut d = image::ImageReader::new(std::io::Cursor::new(&i.bytes)).with_guessed_format().ok()?.into_decoder().ok()?;
        let straight = d.orientation().ok()? == image::metadata::Orientation::NoTransforms;
        // A photo stays the file it is: what it lost once it does not lose again.
        if i.mime == "image/jpeg" && i.bytes.starts_with(&[0xFF, 0xD8]) && straight && matches!(d.color_type(), image::ColorType::Rgb8) && d.original_color_type() == image::ExtendedColorType::Rgb8 {
            let (w, h) = d.dimensions();
            let x = self.raw_stream(&format!("/Type/XObject/Subtype/Image/Width {w}/Height {h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Interpolate true/Filter/DCTDecode"), &i.bytes);
            self.drawn.push(x);
            return Some(x);
        }
        let turn = d.orientation().ok()?;
        let mut p = image::DynamicImage::from_decoder(d).ok()?;
        p.apply_orientation(turn);
        let p = p.into_rgba8();
        Some(self.pixels(p.width(), p.height(), p.as_raw()))
    }
    /// Pixels whose colours are apart from their alpha.
    fn pixels(&mut self, w: u32, h: u32, rgba: &[u8]) -> usize {
        let (all, _) = rgba.as_chunks::<4>();
        let mask = all.iter().any(|p| p[3] != 255).then(|| {
            let a: Vec<u8> = all.iter().map(|p| p[3]).collect();
            self.stream(&format!("/Type/XObject/Subtype/Image/Width {w}/Height {h}/ColorSpace/DeviceGray/BitsPerComponent 8/Interpolate true"), &a)
        });
        let mut rgb: Vec<u8> = all.iter().flat_map(|p| [p[0], p[1], p[2]]).collect();
        if mask.is_some() {
            bleed(w as usize, all, &mut rgb)
        }
        let mask = mask.map_or(String::new(), |m| format!("/SMask {m} 0 R"));
        let x = self.stream(&format!("/Type/XObject/Subtype/Image/Width {w}/Height {h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Interpolate true{mask}"), &rgb);
        self.drawn.push(x);
        x
    }
    fn shot(&mut self, b: &Bitmap, r: Rect) {
        let x = self.pixels(b.w, b.h, &b.straight());
        self.stamp(x, r)
    }

    fn drawing(&mut self, page: &Page, d: &Drawing) {
        self.turn(d.turn);
        if !d.spills {
            self.cut(&Path::Round(Round { rect: d.rect, ..Round::default() }))
        }
        let Some(all) = outlines(self.paper, page, d.node, d.rect) else { return };
        for o in &all {
            self.say("q");
            self.outline(o);
            self.say("Q")
        }
    }
    fn outline(&mut self, o: &Outline) {
        // Its fill and its line over one another must not show through each other.
        let both = o.fill.is_some() && o.stroke.is_some() && o.opacity < 1.0;
        if both {
            let one = Outline { path: o.path.clone(), turn: o.turn, fill: o.fill.clone(), fill_turn: o.fill_turn, even: o.even, stroke: o.stroke.clone(), opacity: 1.0 };
            let x = self.form("/Group<</S/Transparency/CS/DeviceRGB/I true>>", |s| s.outline(&one));
            self.alpha(o.opacity);
            return self.say(&format!("/X{x} Do"));
        }
        self.turn(Some(o.turn));
        if let Some(p) = &o.fill {
            self.say("q");
            if let Paint::Color(c) = p {
                self.color(c.with_alpha(c.a * o.opacity), false);
                self.path(&o.path);
                self.say(if o.even { "f*" } else { "f" })
            } else {
                self.cut(&Path::Lines(o.path.clone(), o.even));
                if o.fill_turn != SAME {
                    self.turn(Some(o.fill_turn))
                }
                self.paint(&p.faded(o.opacity))
            }
            self.say("Q")
        }
        if let Some(s) = &o.stroke {
            self.color(s.color.with_alpha(s.color.a * o.opacity), true);
            let dashes = if s.dashes.is_empty() { String::new() } else { format!(" [{}] {} d", s.dashes.iter().map(|d| num(*d)).collect::<Vec<_>>().join(" "), num(s.from)) };
            self.say(&format!("{} w {} J {} j {} M{dashes}", num(s.width), s.cap, s.join, num(s.sharp.max(1.0))));
            self.path(&o.path);
            self.say("S")
        }
    }

    fn text(&mut self, page: &Page, t: &Text) {
        self.turn(t.turn);
        let r = &t.run;
        let color = rgba(r.color);
        for s in t.shadows.iter().rev() {
            let all: Vec<Seg> = drawn(page, t).iter().map(|g| map_seg(g, &|x, y| (x + s.x, y + s.y))).collect();
            self.say("q");
            if s.blur > 0.0 {
                let r = [r.rect[0] + s.x, r.rect[1] + s.y, r.rect[2], r.rect[3]];
                self.soft(&all, grown(r, s.blur * 1.5 + t.run.size * 0.3), s.blur, false, s.color)
            } else {
                self.color(s.color, false);
                self.path(&all);
                self.say("f")
            }
            self.say("Q")
        }
        if let Some(p) = &t.fill {
            self.say("q");
            self.cut(&Path::Lines(drawn(page, t), false));
            self.paint(p);
            self.say("Q")
        }
        if !r.shape.is_empty() {
            self.color(color, false);
            self.path(&r.shape);
            return self.say("f");
        }
        // Drawn already, they are still there to be copied.
        let unseen = t.unseen || color.a <= 0.0;
        if unseen { self.state("/ca 0/CA 0".into()) } else { self.color(color, false) }
        self.letters(page, t);
        if unseen {
            return;
        }
        // As thick and as far as browsers draw them for most fonts.
        let thick = (r.size / 14.0).max(1.0);
        for (c, y) in [(r.underline, r.baseline + r.size * 0.11), (r.overline, r.baseline - r.size * 0.95), (r.strike, r.baseline - r.size * 0.3)] {
            if let Some(c) = c {
                self.say("q");
                self.color(rgba(c), false);
                self.say(&format!("{} {} {} {} re f Q", num(r.rect[0]), num(y - if y < r.baseline { thick / 2.0 } else { 0.0 }), num(r.rect[2]), num(thick)))
            }
        }
    }
    fn letters(&mut self, page: &Page, t: &Text) {
        let r = &t.run;
        // The letters side by side that one font holds are said at once.
        let mut row: Option<(usize, f32, f32, [f32; 4])> = None;
        let mut said = String::new();
        self.say("BT");
        for l in &r.letters {
            let Some(g) = self.letter(page, l, r.size) else { continue };
            let (font, code) = (g / 256, g % 256);
            let on = row.filter(|(f, _, y, a)| *f == font && (y - l.y).abs() < 0.01 && *a == l.axes && l.axes[0] == 1.0);
            match on {
                Some((_, x, ..)) => {
                    let off = (x - l.x) / r.size * 1000.0;
                    if off.abs() > 0.5 {
                        said.push_str(&format!(">{}<", show(off, 1)))
                    }
                }
                None => {
                    if !said.is_empty() {
                        self.say(&format!("[<{said}>] TJ"));
                        said.clear()
                    }
                    let [a, b, c, d] = l.axes;
                    self.say(&format!("/F{font} {} Tf {} {} {} {} {} {} Tm", num(r.size), num(a), num(b), num(-c), num(-d), num(l.x), num(l.y)))
                }
            }
            said.push_str(&format!("{code:02x}"));
            row = Some((font, l.x + self.letters[g].wide * r.size / 1000.0, l.y, l.axes))
        }
        if !said.is_empty() {
            self.say(&format!("[<{said}>] TJ"))
        }
        self.say("ET")
    }
    /// Which letter of the file it is, added when it is new.
    fn letter(&mut self, page: &Page, l: &moteur::Lettre, size: f32) -> Option<usize> {
        let key = (self.book, l.font, l.glyph, l.text.clone());
        if let Some(g) = self.known.get(&key) {
            return Some(*g);
        }
        let wide = l.advance / size.max(0.01) * 1000.0;
        let body = match page.letter(l.font, l.glyph) {
            Some(Forme::Contour { path: p, bold }) => {
                let up: Vec<Seg> = p.iter().map(|s| map_seg(s, &|x, y| (x, -y))).collect();
                let paint = if p.is_empty() { String::new() } else if bold > 0.0 { format!("{} w 1 j {} B", num(bold), path(&up)) } else { format!("{} f", path(&up)) };
                // Its box is only asked to be large enough.
                format!("{} 0 -2000 -2000 4000 4000 d1\n{paint}", num(wide))
            }
            Some(Forme::Image { png, rect: [x, y, w, h] }) => {
                let p = image::load_from_memory(&png).ok()?.into_rgba8();
                let o = self.pixels(p.width(), p.height(), p.as_raw());
                format!("{} 0 d0\nq {} 0 0 {} {} {} cm /X{o} Do Q", num(wide), num(w), num(h), num(x), num(-y - h))
            }
            None => format!("{} 0 0 0 0 0 d1", num(wide)),
        };
        let object = self.stream("", body.as_bytes());
        self.letters.push(Glyph { object, wide, says: l.text.clone() });
        self.known.insert(key, self.letters.len() - 1);
        Some(self.letters.len() - 1)
    }
    /// The fonts of the file, 256 letters each, by their name.
    fn fonts(&mut self) -> String {
        let letters = std::mem::take(&mut self.letters);
        let mut out = String::new();
        for (n, some) in letters.chunks(256).enumerate() {
            let mut says = String::from("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapType 2 def\n/CMapName /Kalka def\n1 begincodespacerange\n<00> <ff>\nendcodespacerange\n");
            for (k, some) in some.chunks(100).enumerate() {
                says.push_str(&format!("{} beginbfchar\n", some.len()));
                for (i, g) in some.iter().enumerate() {
                    says.push_str(&format!("<{:02x}> <{}>\n", k * 100 + i, g.says.encode_utf16().map(|u| format!("{u:04x}")).collect::<String>()))
                }
                says.push_str("endbfchar\n")
            }
            says.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
            let says = self.stream("", says.as_bytes());
            let names: String = (0..some.len()).map(|i| format!("/a{i}")).collect();
            let procs: String = some.iter().enumerate().map(|(i, g)| format!("/a{i} {} 0 R", g.object)).collect();
            let wide: Vec<String> = some.iter().map(|g| num(g.wide)).collect();
            let o = self.add(format!(
                "<</Type/Font/Subtype/Type3/FontBBox[-2000 -2000 4000 4000]/FontMatrix[.001 0 0 .001 0 0]/Resources 3 0 R/FirstChar 0/LastChar {}/Widths[{}]/Encoding<</Type/Encoding/Differences[0{names}]>>/CharProcs<<{procs}>>/ToUnicode {says} 0 R>>",
                some.len() - 1,
                wide.join(" ")
            ));
            out.push_str(&format!("/F{n} {o} 0 R"))
        }
        out
    }
}

/// The outlines of all the letters of a run.
fn drawn(page: &Page, t: &Text) -> Vec<Seg> {
    let k = t.run.size / 1000.0;
    let mut out = vec![];
    for l in &t.run.letters {
        let [a, b, c, d] = l.axes;
        if let Some(Forme::Contour { path, .. }) = page.letter(l.font, l.glyph) {
            out.extend(path.iter().map(|s| map_seg(s, &|x, y| (l.x + (a * x + c * y) * k, l.y + (b * x + d * y) * k))))
        }
    }
    out
}

/// The function of a gradient: from each stop to the next.
fn function(stops: &[Stop], of: &dyn Fn(&Rgba) -> String) -> String {
    let one = |a: &Rgba, b: &Rgba| format!("<</FunctionType 2/Domain[0 1]/C0[{}]/C1[{}]/N 1>>", of(a), of(b));
    let mut all = stops.to_vec();
    let Some((first, last)) = all.first().copied().zip(all.last().copied()) else { return one(&Rgba::BLACK, &Rgba::BLACK) };
    if first.0 > 0.0 {
        all.insert(0, (0.0, first.1))
    }
    if last.0 < 1.0 || all.len() < 2 {
        all.push((1.0, last.1))
    }
    let mut parts = String::new();
    let mut bounds = vec![];
    for p in all.windows(2) {
        // A step has no length: it is the end of one part and the start of the next.
        if p[1].0 - p[0].0 < 1e-5 {
            continue;
        }
        if !parts.is_empty() {
            bounds.push(show(p[0].0, 5))
        }
        parts.push_str(&one(&p[0].1, &p[1].1))
    }
    let count = bounds.len() + 1;
    if count == 1 {
        return parts;
    }
    format!("<</FunctionType 3/Domain[0 1]/Functions[{parts}]/Bounds[{}]/Encode[{}]>>", bounds.join(" "), "0 1 ".repeat(count))
}

pub(crate) fn on(t: &Turn, x: f32, y: f32) -> (f32, f32) {
    let p = then(t, &[1.0, 0.0, 0.0, 1.0, x, y]);
    (p[4], p[5])
}
/// A number as PDF reads it: no exponent.
fn num(v: f32) -> String {
    show(if v.is_finite() { v } else { 0.0 }, 4)
}
fn path(all: &[Seg]) -> String {
    let mut out = String::new();
    let mut at = (0.0, 0.0);
    let mut put = |v: &[f32], c: char| {
        for v in v {
            out.push_str(&show(*v, 3));
            out.push(' ')
        }
        out.push(c);
        out.push(' ')
    };
    for s in plain(all).iter() {
        match *s {
            Seg::M(x, y) => put(&[x, y], 'm'),
            Seg::L(x, y) => put(&[x, y], 'l'),
            Seg::Q(a, b, x, y) | Seg::K(a, b, _, x, y) => {
                let two = |p: f32, q: f32| p + (q - p) * 2.0 / 3.0;
                put(&[two(at.0, a), two(at.1, b), two(x, a), two(y, b), x, y], 'c')
            }
            Seg::C(a, b, c, d, x, y) => put(&[a, b, c, d, x, y], 'c'),
            Seg::Z => put(&[], 'h'),
        }
        if let Seg::M(x, y) | Seg::L(x, y) | Seg::Q(_, _, x, y) | Seg::C(.., x, y) = *s {
            at = (x, y)
        }
    }
    out
}
/// Words for a reader's window, in the one alphabet every reader knows.
fn words16(s: &str) -> String {
    format!("<feff{}>", s.encode_utf16().map(|u| format!("{u:04x}")).collect::<String>())
}

/// Gives what can't be seen the colour next to it: readers make a picture smaller without looking at its
/// mask, and black would come in at the edges.
pub(crate) fn bleed(w: usize, all: &[[u8; 4]], rgb: &mut [u8]) {
    let mut known: Vec<bool> = all.iter().map(|p| p[3] > 0).collect();
    let mut take = |i: usize, from: usize| {
        if !known[i] && known[from] {
            rgb.copy_within(from * 3..from * 3 + 3, i * 3);
            known[i] = true
        }
    };
    for i in (0..all.len()).filter(|i| i % w > 0) {
        take(i, i - 1)
    }
    for i in (0..all.len()).rev().filter(|i| i % w + 1 < w) {
        take(i, i + 1)
    }
    for i in w..all.len() {
        take(i, i - w)
    }
    for i in (0..all.len().saturating_sub(w)).rev() {
        take(i, i + w)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_gradient_with_a_step_is_in_parts() {
        let c = |at, v| (at, Rgba::of(v));
        let of = |c: &Rgba| show(c.r, 0);
        assert_eq!(function(&[c(0.0, 0xff), c(0.5, 0xff), c(0.5, 0xff0000ff), c(1.0, 0xff0000ff)], &of), "<</FunctionType 3/Domain[0 1]/Functions[<</FunctionType 2/Domain[0 1]/C0[0]/C1[0]/N 1>><</FunctionType 2/Domain[0 1]/C0[1]/C1[1]/N 1>>]/Bounds[0.5]/Encode[0 1 0 1 ]>>");
        assert!(function(&[c(0.5, 0xff)], &of).starts_with("<</FunctionType 3"))
    }
}
