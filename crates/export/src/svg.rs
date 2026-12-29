// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! SVG: each layer a group with its name, in the order they are painted, with its words as text. The file is
//! whole: its images and its fonts are in it.
use crate::ground::{Image, Paint, Rect, Stop};
use crate::links::{Links, base64};
use crate::look::Paper;
use crate::markup::{is_ours, svg_tag};
use crate::picture::{Bitmap, write_picture};
use crate::scene::*;
use crate::{Format, sheet};
use kalka_doc::{Id, Kind, name};
use kalka_style::Rgba;
use kalka_style::value::show;
use moteur::{Forme, Ligne, Page, Seg};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

pub(crate) struct Svg<'a, 'b> {
    paper: &'b Paper<'a>,
    page: &'b Page,
    links: &'b mut Links<'a>,
    out: String,
    defs: String,
    /// How many things were defined, which names the next one.
    count: usize,
    names: HashMap<String, usize>,
    /// The families the words ask for.
    pub families: String,
    /// Images used more than once are there once.
    images: HashMap<*const Image, String>,
    /// The part of a drawing that was asked for.
    pub only: Option<Id>,
}

/// The file around what the layers draw.
pub(crate) fn file(w: f32, h: f32, title: &str, fonts: &str, defs: &str, body: &str) -> String {
    let mut out = format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{0}\" height=\"{1}\" viewBox=\"0 0 {0} {1}\" fill=\"none\">\n", n(w), n(h));
    out.push_str("  <title>");
    kalka_doc::escape_text(&mut out, title);
    out.push_str("</title>\n");
    if !fonts.is_empty() {
        out.push_str(&format!("  <style>\n{}  </style>\n", fonts.replace('<', "%3C")))
    }
    if !defs.is_empty() {
        out.push_str(&format!("  <defs>\n{defs}  </defs>\n"))
    }
    out + body + "</svg>\n"
}

impl<'a, 'b> Svg<'a, 'b> {
    pub fn new(paper: &'b Paper<'a>, page: &'b Page, links: &'b mut Links<'a>, count: usize) -> Self {
        Svg { paper, page, links, out: String::new(), defs: String::new(), count, names: HashMap::new(), families: String::new(), images: HashMap::new(), only: None }
    }
    /// What it wrote: the definitions, the drawing, and how many things have a number now.
    pub fn done(self) -> (String, String, String, usize) {
        (self.defs, self.out, self.families, self.count)
    }

    fn line(&mut self, level: usize, s: &str) {
        for _ in 0..level {
            self.out.push_str("  ")
        }
        self.out.push_str(s);
        self.out.push('\n')
    }
    /// Defines an element from what is after its name, and answers its id.
    fn define(&mut self, tag: &str, rest: &str) -> String {
        self.count += 1;
        let id = format!("{}{}", tag.trim_end_matches("Gradient").trim_end_matches("Path"), self.count);
        self.defs.push_str(&format!("    <{tag} id=\"{id}\"{rest}\n"));
        id
    }
    /// ` id="Card"`, or `Card_2` when there is one: programs show it as the name of the layer.
    fn named(&mut self, id: Option<Id>) -> String {
        let Some(id) = id else { return String::new() };
        let name = self.paper.doc.layer_name(id).to_string();
        let name = name.trim();
        let used = self.names.entry(name.into()).or_default();
        *used += 1;
        let name = if *used > 1 { format!("{name}_{used}") } else { name.into() };
        attr("id", &name)
    }

    pub fn parts(&mut self, parts: &[Part], level: usize) {
        for p in parts {
            self.part(p, None, level)
        }
    }
    /// `known` when the group just around it, which nothing else needs, had the name.
    fn part(&mut self, p: &Part, known: Option<Id>, level: usize) {
        match p {
            Part::Group(g) => self.group(g, level),
            Part::Shape(s) => self.shape(s, known, level),
            Part::Photo(p) => {
                let name = self.named(known) + &turn(p.turn);
                let image = self.image(&p.image, p.rect);
                let one = self.seen(&image, p.inside, p.rect);
                self.wrapped(&name, &[one], level)
            }
            Part::Shot(s) => {
                let name = self.named(known);
                if let Some(data) = png(&s.picture) {
                    self.line(level, &format!("<image{name}{} preserveAspectRatio=\"none\" href=\"{data}\"/>", spot(s.rect)))
                }
            }
            Part::Text(t) => self.text(t, known, level),
            Part::Drawing(d) => self.drawing(d, known, level),
        }
    }
    fn group(&mut self, g: &Group, level: usize) {
        if let ([one], true) = (&g.parts[..], g.is_plain())
            && !matches!(one, Part::Group(_))
        {
            return self.part(one, g.id, level);
        }
        let mut at = self.named(g.id);
        if g.opacity < 1.0 {
            at.push_str(&format!(" opacity=\"{}\"", show(g.opacity, 3)))
        }
        if !g.effects.is_empty() {
            let mut far = 0.0f32;
            let mut steps = String::new();
            for e in &g.effects {
                match e {
                    Effect::Blur(b) => {
                        far += b * 3.0;
                        steps.push_str(&format!("<feGaussianBlur stdDeviation=\"{}\"/>", n(*b)))
                    }
                    Effect::Shadow(s) => {
                        far += s.blur * 3.0 + s.x.abs().max(s.y.abs());
                        steps.push_str(&format!("<feDropShadow dx=\"{}\" dy=\"{}\" stdDeviation=\"{}\"{}/>", n(s.x), n(s.y), n(s.blur), paint("flood-color", "flood-opacity", s.color)))
                    }
                }
            }
            let id = self.define("filter", &format!("{} filterUnits=\"userSpaceOnUse\" color-interpolation-filters=\"sRGB\">{steps}</filter>", spot(grown(g.reach, far + 2.0))));
            at.push_str(&format!(" filter=\"url(#{id})\""))
        }
        if let Some(c) = &g.cut {
            at.push_str(&self.clip(&c.path, c.turn))
        }
        if !g.blend.is_empty() {
            at.push_str(&attr("style", &format!("mix-blend-mode:{}", g.blend)))
        }
        self.line(level, &format!("<g{at}>"));
        self.parts(&g.parts, level + 1);
        self.line(level, "</g>")
    }
    /// A picture through the box it is seen in. The cut is around it: the picture has a place of its own.
    fn seen(&mut self, image: &str, inside: Round, rect: Rect) -> String {
        if holds(inside, rect) {
            return format!("<{image}/>");
        }
        let clip = self.clip(&Path::Round(inside), None);
        format!("<g{clip}><{image}/></g>")
    }
    /// ` clip-path="…"` for a shape.
    fn clip(&mut self, p: &Path, t: Option<Turn>) -> String {
        let shape = match p {
            Path::Round(r) => boxed(r),
            Path::Lines(s, even) => format!("path d=\"{}\"{}", path(s), if *even { " clip-rule=\"evenodd\"" } else { "" }),
        };
        let id = self.define("clipPath", &format!("><{shape}{}/></clipPath>", turn(t)));
        format!(" clip-path=\"url(#{id})\"")
    }
    /// Elements that are one layer: a group when there are more than one.
    fn wrapped(&mut self, at: &str, all: &[String], level: usize) {
        match all {
            [] => {}
            [one] if at.is_empty() => self.line(level, one),
            // A cut is told where the element is, before it is turned.
            [one] => {
                let end = one.find([' ', '/']).unwrap_or(one.len());
                self.line(level, &format!("{}{at}{}", &one[..end], &one[end..]))
            }
            all => {
                self.line(level, &format!("<g{at}>"));
                for a in all {
                    self.line(level + 1, a)
                }
                self.line(level, "</g>")
            }
        }
    }

    fn shape(&mut self, s: &Shape, known: Option<Id>, level: usize) {
        let mut all = vec![];
        let full = s.is_full();
        for w in s.shadows.iter().rev() {
            let cast = s.round.grown(w.spread).moved(w.x, w.y);
            let mut at = paint("fill", "fill-opacity", w.color);
            if w.blur > 0.0 {
                at.push_str(&self.blur(cast.rect, w.blur))
            }
            let one = format!("<{}{at}/>", boxed(&cast));
            // A box that lets things through does not show its shadow under itself.
            if full {
                all.push(one)
            } else {
                let around = grown(union(cast.rect, s.round.rect), w.blur * 2.0 + 2.0);
                let hole = [square(around), s.round.path()].concat();
                let clip = self.clip(&Path::Lines(hole, true), None);
                all.push(format!("<g{clip}>{one}</g>"))
            }
        }
        // One element says the fill and the line when the line hides the edge of the fill.
        let one_line = s.border.iter().all(|e| *e == s.border[0]) && s.border[0].width > 0.0 && s.border[0].color.0.a >= 1.0 && s.border[0].line == Line::Solid;
        let joined = one_line && s.fills.len() == 1 && s.inner.is_empty() && s.fills[0].inside == s.round && !matches!(s.fills[0].paint, Paint::Image(_)) && s.fills[0].again == [false; 2] && covers(s.fills[0].tile, s.round.rect);
        if joined {
            let e = s.border[0];
            let fill = self.paint(&s.fills[0].paint);
            all.push(format!("<{}{fill}{} stroke-width=\"{}\"/>", boxed(&s.round.grown(-e.width / 2.0)), paint("stroke", "stroke-opacity", e.color.0), n(e.width)))
        } else {
            for f in &s.fills {
                all.push(self.fill(f))
            }
            for w in s.inner.iter().rev() {
                all.push(self.inner(s, w))
            }
            for l in strokes(&s.round, &s.border) {
                all.push(self.stroke(&l))
            }
        }
        if let Some((e, by)) = s.outline {
            for l in strokes(&s.round.grown(by + e.width), &[e; 4]) {
                all.push(self.stroke(&l))
            }
        }
        let at = self.named(known) + &turn(s.turn);
        self.wrapped(&at, &all, level)
    }
    fn blur(&mut self, r: Rect, blur: f32) -> String {
        // Three deviations away it has faded; one deviation is half the blur.
        let id = self.define("filter", &format!("{} filterUnits=\"userSpaceOnUse\" color-interpolation-filters=\"sRGB\"><feGaussianBlur stdDeviation=\"{}\"/></filter>", spot(grown(r, blur * 1.5 + 1.0)), n(blur / 2.0)));
        format!(" filter=\"url(#{id})\"")
    }
    fn inner(&mut self, s: &Shape, w: &Shadow) -> String {
        let inside = s.round.less(s.border.map(|e| e.width));
        let light = inside.grown(-w.spread).moved(w.x, w.y);
        let far = grown(union(inside.rect, light.rect), w.blur * 2.0 + 10.0);
        let ring = [square(far), light.path()].concat();
        let blur = if w.blur > 0.0 { self.blur(far, w.blur) } else { String::new() };
        let clip = self.clip(&Path::Round(inside), None);
        format!("<g{clip}><path d=\"{}\" fill-rule=\"evenodd\"{}{blur}/></g>", path(&ring), paint("fill", "fill-opacity", w.color))
    }
    fn stroke(&mut self, s: &Stroke) -> String {
        match s {
            Stroke::Around(r, e) => format!("<{}{}{}/>", boxed(r), line_of(e, round_length(r)), ""),
            Stroke::Area(p, c, wedge) => {
                let clip = wedge.as_ref().map_or(String::new(), |w| self.clip(&Path::Lines(w.clone(), false), None));
                format!("<path d=\"{}\" fill-rule=\"evenodd\"{}{clip}/>", path(p), paint("fill", "fill-opacity", *c))
            }
            Stroke::Side([a, b, c, d], e) => format!("<path d=\"M{} {}L{} {}\"{}/>", n(*a), n(*b), n(*c), n(*d), line_of(e, (c - a).hypot(d - b))),
        }
    }
    fn fill(&mut self, f: &Fill) -> String {
        if f.again != [false; 2] {
            let inside = match &f.paint {
                Paint::Image(i) => format!("<{}/>", self.image(i, f.tile)),
                p => format!("<rect{}{}/>", spot(f.tile), self.paint(p)),
            };
            let id = self.define("pattern", &format!("{} patternUnits=\"userSpaceOnUse\">{inside}</pattern>", spot(f.tile)));
            // It goes on one way only: the other way it stops with its tile.
            let mut shown = f.inside;
            if f.again.contains(&false) {
                let k = usize::from(f.again[0]);
                shown = Round { rect: f.tile, ..Round::default() };
                (shown.rect[1 - k], shown.rect[3 - k]) = (f.inside.rect[1 - k], f.inside.rect[3 - k]);
                let clip = if holds(f.inside, shown.rect) { String::new() } else { self.clip(&Path::Round(f.inside), None) };
                return format!("<{} fill=\"url(#{id})\"{clip}/>", boxed(&shown));
            }
            return format!("<{} fill=\"url(#{id})\"/>", boxed(&shown));
        }
        if let Paint::Image(i) = &f.paint {
            let image = self.image(i, f.tile);
            return self.seen(&image, f.inside, f.tile);
        }
        let paint = self.paint(&f.paint);
        if covers(f.tile, f.inside.rect) {
            return format!("<{}{paint}/>", boxed(&f.inside));
        }
        let clip = if holds(f.inside, f.tile) { String::new() } else { self.clip(&Path::Round(f.inside), None) };
        format!("<rect{}{paint}{clip}/>", spot(f.tile))
    }
    /// ` fill="…"`, a gradient defined first.
    fn paint(&mut self, p: &Paint) -> String {
        let stops = |s: &[Stop]| s.iter().map(|s| format!("<stop offset=\"{}\"{}/>", show(s.0, 4), paint("stop-color", "stop-opacity", s.1))).collect::<String>();
        let id = match p {
            Paint::Color(c) => return paint("fill", "fill-opacity", *c),
            Paint::Linear { from, to, stops: s } => self.define(
                "linearGradient",
                &format!(" x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\" gradientUnits=\"userSpaceOnUse\">{}</linearGradient>", n(from[0]), n(from[1]), n(to[0]), n(to[1]), stops(s)),
            ),
            Paint::Radial { at, radii: [rx, ry], stops: s } => {
                let place = if (rx - ry).abs() < 0.01 {
                    format!(" cx=\"{}\" cy=\"{}\" r=\"{}\"", n(at[0]), n(at[1]), n(*rx))
                } else {
                    format!(" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"matrix({} 0 0 {} {} {})\"", n(*rx), n(*ry), n(at[0]), n(at[1]))
                };
                self.define("radialGradient", &format!("{place} gradientUnits=\"userSpaceOnUse\">{}</radialGradient>", stops(s)))
            }
            Paint::Image(_) => return String::new(),
        };
        format!(" fill=\"url(#{id})\"")
    }
    /// The start of the element that shows a picture. A large one is in the file once.
    fn image(&mut self, i: &Rc<Image>, r: Rect) -> String {
        let id = match self.images.get(&Rc::as_ptr(i)) {
            Some(id) => id.clone(),
            None => {
                let data = format!("data:{};base64,{}", i.mime, base64(&i.bytes));
                let id = self.define("image", &format!(" width=\"{}\" height=\"{}\" preserveAspectRatio=\"none\" href=\"{data}\"/>", n(i.w), n(i.h)));
                self.images.insert(Rc::as_ptr(i), id.clone());
                id
            }
        };
        let (kx, ky) = (r[2] / i.w.max(1e-3), r[3] / i.h.max(1e-3));
        format!("use href=\"#{id}\" transform=\"matrix({} 0 0 {} {} {})\"", show(kx, 6), show(ky, 6), n(r[0]), n(r[1]))
    }

    fn text(&mut self, t: &Text, known: Option<Id>, level: usize) {
        let mut all = vec![];
        let color = rgba(t.run.color);
        for s in t.shadows.iter().rev() {
            let mut at = paint("fill", "fill-opacity", Rgba { a: s.color.a, ..s.color });
            if s.blur > 0.0 {
                at.push_str(&self.blur(grown(t.run.rect, t.run.size), s.blur))
            }
            all.extend(self.words(t, &at).into_iter().map(|w| format!("<g transform=\"translate({} {})\">{w}</g>", n(s.x), n(s.y))))
        }
        if let Some(p) = &t.fill {
            let at = self.paint(p);
            all.extend(self.words(t, &at))
        }
        if color.a > 0.0 {
            all.extend(self.words(t, &paint("fill", "fill-opacity", color)))
        }
        let at = self.named(known) + &turn(t.turn);
        self.wrapped(&at, &all, level)
    }
    /// The words of a run in one paint.
    fn words(&mut self, t: &Text, paint: &str) -> Vec<String> {
        let r = &t.run;
        if !r.shape.is_empty() {
            return vec![format!("<path d=\"{}\"{paint}/>", path(&r.shape))];
        }
        let Some(first) = r.letters.first() else { return vec![] };
        if t.goes_down {
            return drawn(self.page, r, paint);
        }
        self.families.push_str(&t.family);
        self.families.push(',');
        let mut at = attr("font-family", &t.family);
        at.push_str(&format!(" font-size=\"{}\"", n(r.size)));
        if r.weight != 400.0 {
            at.push_str(&format!(" font-weight=\"{}\"", show(r.weight, 0)))
        }
        if r.italic {
            at.push_str(" font-style=\"italic\"")
        }
        if r.letter_spacing != 0.0 {
            at.push_str(&format!(" letter-spacing=\"{}\"", show(r.letter_spacing, 3)))
        }
        if t.word_spacing != 0.0 && !t.justified {
            at.push_str(&format!(" word-spacing=\"{}\"", n(t.word_spacing)))
        }
        let marks: Vec<&str> = [(r.underline, "underline"), (r.overline, "overline"), (r.strike, "line-through")].into_iter().filter(|m| m.0.is_some()).map(|m| m.1).collect();
        if !marks.is_empty() {
            at.push_str(&format!(" text-decoration=\"{}\"", marks.join(" ")))
        }
        if r.text.contains("  ") || r.text.starts_with(' ') || r.text.contains('\t') {
            at.push_str(" xml:space=\"preserve\"")
        }
        let y = n(r.baseline);
        let mut inside = String::new();
        let start = if t.from_right {
            at.push_str(" direction=\"rtl\"");
            r.rect[0] + r.rect[2]
        } else {
            first.x
        };
        if t.justified && !t.from_right && r.text.contains(' ') {
            // Each word is where the line put it.
            let mut word = String::new();
            let mut from = first.x;
            for l in &r.letters {
                if l.text == " " {
                    push_word(&mut inside, &mut word, from);
                    from = l.x + l.advance;
                    continue;
                }
                if word.is_empty() {
                    from = l.x
                }
                word.push_str(&l.text)
            }
            push_word(&mut inside, &mut word, from)
        } else {
            kalka_doc::escape_text(&mut inside, if marks.is_empty() { r.text.trim_end() } else { &r.text })
        }
        vec![format!("<text x=\"{}\" y=\"{y}\"{at}{paint}>{inside}</text>", n(start))]
    }

    /// A drawing of the document, its rules written in its elements.
    fn drawing(&mut self, w: &Drawing, known: Option<Id>, level: usize) {
        let d = self.paper.doc;
        let mut ids = HashSet::new();
        let mut asked = vec![];
        for id in d.walk(w.id) {
            for a in d.node(id).attrs() {
                match a.name.text() {
                    "id" => {
                        ids.insert(a.value.to_string());
                    }
                    n => asked.extend(references(n, &a.value)),
                }
            }
            asked.extend(self.paper.look(id).0.iter().flat_map(|v| references(&v.0, &v.1)))
        }
        self.count += 1;
        let mark = format!("s{}-", self.count);
        // What it shows of another drawing of the page comes along.
        let mut more = String::new();
        let page = d.page_of(w.id);
        let mut i = 0;
        while i < asked.len() && i < 1000 {
            let want = asked[i].clone();
            i += 1;
            if !ids.insert(want.clone()) {
                continue;
            }
            let Some(p) = page else { continue };
            if let Some(id) = d.walk(d.pages()[p].body).find(|id| d.attr(*id, name::ID) == want) {
                for x in d.walk(id) {
                    asked.extend(d.node(x).attrs().iter().flat_map(|a| references(a.name.text(), &a.value)));
                    ids.extend(d.node(x).attrs().iter().filter(|a| a.name.text() == "id").map(|a| a.value.to_string()))
                }
                self.element(id, &mark, &ids, &mut more)
            }
        }
        let mut at = self.named(known);
        let said = self.page.styles(w.node, &["color", "fill", "stroke", "stroke-width", "overflow-x", "font-family", "font-size", "font-weight"]);
        let said = |i: usize| said[i].clone().unwrap_or_default();
        at.push_str(&spot(w.rect));
        for a in d.node(w.id).attrs() {
            let n = a.name.text();
            if matches!(n.to_ascii_lowercase().as_str(), "viewbox" | "preserveaspectratio" | "stroke-linecap" | "stroke-linejoin" | "stroke-dasharray" | "stroke-miterlimit" | "fill-rule" | "clip-rule" | "stroke-opacity" | "fill-opacity") {
                at.push_str(&attr(cased(n), &a.value))
            }
        }
        let mut style = self.style(w.id, true);
        style.retain(|s| !matches!(s.0.as_str(), "color" | "fill" | "stroke" | "stroke-width"));
        style.push(("color".into(), said(0)));
        for (i, n) in [(1, "fill"), (2, "stroke"), (3, "stroke-width")] {
            style.push((n.into(), said(i)))
        }
        if said(4) == "visible" {
            style.push(("overflow".into(), "visible".into()))
        }
        if d.walk(w.id).any(|id| d.node(id).tag() == "text") {
            self.families.push_str(&said(5));
            for (i, n) in [(5, "font-family"), (6, "font-size"), (7, "font-weight")] {
                style.push((n.into(), said(i)))
            }
        }
        let style: Vec<String> = style.iter().filter(|s| !s.1.is_empty()).map(|s| format!("{}:{}", s.0, renamed(&s.0, &s.1, &mark, &ids))).collect();
        at.push_str(&attr("style", &style.join(";")));
        let mut body = String::new();
        if !more.is_empty() {
            body.push_str(&format!("<defs>{more}</defs>"))
        }
        for c in d.children(w.id) {
            self.element(c, &mark, &ids, &mut body)
        }
        let one = format!("<svg{at}>{body}</svg>");
        let one = if w.turn.is_some() { format!("<g{}>{one}</g>", turn(w.turn)) } else { one };
        self.line(level, &one)
    }
    /// What the rules and the style of an element of a drawing say of how it is drawn.
    fn style(&self, id: Id, root: bool) -> Vec<(String, String)> {
        let keeps = |n: &str| {
            n.starts_with("fill") || n.starts_with("stroke") || n.starts_with("stop-") || n.starts_with("marker") || matches!(n, "color" | "clip-rule" | "paint-order" | "vector-effect" | "shape-rendering")
                || !root && (n.starts_with("font") || n.starts_with("flood-") || matches!(n, "opacity" | "transform" | "transform-origin" | "transform-box" | "display" | "visibility" | "mix-blend-mode" | "filter" | "clip-path" | "mask" | "letter-spacing" | "text-anchor" | "dominant-baseline" | "d" | "r" | "cx" | "cy" | "rx" | "ry" | "x" | "y" | "width" | "height"))
        };
        self.paper.look(id).0.into_iter().filter(|x| keeps(&x.0)).map(|(n, v)| (n, self.paper.worth(id, &v).into_owned())).collect()
    }
    fn element(&mut self, id: Id, mark: &str, ids: &HashSet<String>, out: &mut String) {
        let d = self.paper.doc;
        let node = d.node(id);
        match node.kind() {
            Kind::Text => return kalka_doc::escape_text(out, node.text()),
            Kind::Element => {}
            _ => return,
        }
        let tag = svg_tag(node.tag());
        // What others are drawn with stays, wherever it is.
        let other = |only: Id| !matches!(tag, "defs" | "symbol" | "clipPath" | "mask" | "filter" | "pattern" | "marker") && !tag.ends_with("Gradient") && !d.up(id).any(|u| u == only) && !d.up(only).any(|u| u == id) && !d.up(id).any(|u| d.node(u).tag() == "defs");
        if self.only.is_some_and(other) {
            return;
        }
        // Nothing in a picture runs.
        if self.paper.is_left_out(id) || matches!(tag, "script" | "foreignObject" | "style") {
            return;
        }
        out.push_str(&format!("<{tag}"));
        for a in node.attrs() {
            let n = a.name.text();
            if is_ours(n) || n.starts_with("on") || n.starts_with("data-") || n.starts_with("aria-") || matches!(n, "class" | "style" | "role" | "xmlns" | "xmlns:xlink") {
                continue;
            }
            if n == "id" {
                out.push_str(&attr(n, &format!("{mark}{}", a.value)));
                continue;
            }
            let v = renamed(n, &a.value, mark, ids);
            let v = if v == *a.value { self.links.attr(tag, n, &v) } else { v };
            if v.trim_start().to_ascii_lowercase().starts_with("javascript:") {
                continue;
            }
            out.push_str(&attr(if n == "xlink:href" { "href" } else { cased(n) }, &v))
        }
        let style: Vec<String> = self.style(id, false).iter().map(|s| format!("{}:{}", s.0, renamed(&s.0, &s.1, mark, ids))).collect();
        if !style.is_empty() {
            if let Some(f) = style.iter().find(|s| s.starts_with("font")) {
                self.families.push_str(f)
            }
            out.push_str(&attr("style", &style.join(";")))
        }
        let mut inside = String::new();
        for c in d.children(id) {
            self.element(c, mark, ids, &mut inside)
        }
        if inside.is_empty() { out.push_str("/>") } else { out.push_str(&format!(">{inside}</{tag}>")) }
    }
}

/// The fonts of the document the words ask for.
pub(crate) fn fonts(paper: &Paper, links: &mut Links, families: &str) -> String {
    let css = links.font_faces(&paper.sheet, families);
    let mut out = String::new();
    sheet::write(&sheet::read(&css), 2, &mut out);
    out
}

/// Attributes of SVG with capitals.
fn cased(n: &str) -> &str {
    const CAPITALS: &[&str] = &[
        "viewBox", "preserveAspectRatio", "gradientUnits", "gradientTransform", "spreadMethod", "patternUnits", "patternContentUnits", "patternTransform", "clipPathUnits", "maskUnits", "maskContentUnits", "markerWidth", "markerHeight",
        "markerUnits", "refX", "refY", "pathLength", "stdDeviation", "filterUnits", "primitiveUnits", "baseFrequency", "numOctaves", "stitchTiles", "tableValues", "surfaceScale", "specularConstant", "specularExponent", "diffuseConstant",
        "edgeMode", "kernelMatrix", "xChannelSelector", "yChannelSelector", "startOffset", "textLength", "lengthAdjust", "attributeName", "repeatCount", "repeatDur", "keyTimes", "keySplines", "keyPoints", "calcMode", "limitingConeAngle",
        "pointsAtX", "pointsAtY", "pointsAtZ",
    ];
    CAPITALS.iter().find(|c| c.eq_ignore_ascii_case(n)).unwrap_or(&n)
}
/// The ids of the page an attribute or a property names: `url(#a)`, and `#a` alone where that is an address.
fn references(name: &str, v: &str) -> Vec<String> {
    let mut out: Vec<String> = v.split("url(").skip(1).filter_map(|p| p.trim_start_matches(['"', '\'']).strip_prefix('#')?.split(['"', '\'', ')']).next()).map(Into::into).collect();
    if let Some(id) = v.strip_prefix('#').filter(|_| name.ends_with("href")) {
        out.push(id.into())
    }
    out
}
/// A value with the ids of the drawing as the file has them: two drawings may use the same.
fn renamed(name: &str, v: &str, mark: &str, ids: &HashSet<String>) -> String {
    let mut out = v.to_string();
    for r in references(name, v).into_iter().filter(|r| ids.contains(r)).collect::<HashSet<_>>() {
        if name.ends_with("href") {
            return format!("#{mark}{r}");
        }
        for (a, b) in [("url(#", ")"), ("url(\"#", "\")"), ("url('#", "')")] {
            out = out.replace(&format!("{a}{r}{b}"), &format!("url(#{mark}{r})"))
        }
    }
    out
}

fn push_word(out: &mut String, word: &mut String, from: f32) {
    if word.is_empty() {
        return;
    }
    if !out.is_empty() {
        out.push(' ')
    }
    out.push_str(&format!("<tspan x=\"{}\">", n(from)));
    kalka_doc::escape_text(out, word);
    out.push_str("</tspan>");
    word.clear()
}
/// Letters as outlines, for lines that go down.
fn drawn(page: &Page, r: &Ligne, paint: &str) -> Vec<String> {
    let mut all = vec![];
    let mut images = vec![];
    for l in &r.letters {
        let k = r.size / 1000.0;
        let [a, b, c, d] = l.axes;
        match page.letter(l.font, l.glyph) {
            Some(Forme::Contour { path, .. }) => all.extend(path.iter().map(|s| map_seg(s, &|x, y| (l.x + (a * x + c * y) * k, l.y + (b * x + d * y) * k)))),
            Some(Forme::Image { png, rect }) => images.push(format!(
                "<image{} transform=\"matrix({} {} {} {} {} {})\" href=\"data:image/png;base64,{}\"/>",
                spot(rect), show(a * k, 6), show(b * k, 6), show(c * k, 6), show(d * k, 6), n(l.x), n(l.y), base64(&png)
            )),
            None => {}
        }
    }
    if !all.is_empty() {
        images.insert(0, format!("<path d=\"{}\"{paint}/>", path(&all)))
    }
    images
}

fn n(v: f32) -> String {
    show(v, 2)
}
pub(crate) fn rgba([r, g, b, a]: [f32; 4]) -> Rgba {
    Rgba { r, g, b, a }
}
fn attr(name: &str, value: &str) -> String {
    let mut out = format!(" {name}=\"");
    kalka_doc::escape_attr(&mut out, value);
    out.push('"');
    out
}
/// A colour and what it lets through as two attributes: not every program knows `#rrggbbaa`.
fn paint(name: &str, alpha: &str, c: Rgba) -> String {
    let mut out = format!(" {name}=\"#{:06x}\"", c.opaque().bits() >> 8);
    if c.a < 1.0 {
        out.push_str(&format!(" {alpha}=\"{}\"", show(c.a, 3)))
    }
    out
}
fn spot(r: Rect) -> String {
    format!(" x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\"", n(r[0]), n(r[1]), n(r[2]), n(r[3]))
}
fn turn(t: Option<Turn>) -> String {
    t.map_or(String::new(), |t| format!(" transform=\"matrix({} {} {} {} {} {})\"", show(t[0], 5), show(t[1], 5), show(t[2], 5), show(t[3], 5), show(t[4], 3), show(t[5], 3)))
}
/// A box as the start of an element.
fn boxed(r: &Round) -> String {
    if r.is_square() {
        return format!("rect{}", spot(r.rect));
    }
    let [rx, ry] = r.radii[0];
    if r.radii.iter().all(|c| (c[0] - rx).abs() < 0.01 && (c[1] - ry).abs() < 0.01) {
        let ry = if (rx - ry).abs() < 0.01 { String::new() } else { format!(" ry=\"{}\"", n(ry)) };
        return format!("rect{} rx=\"{}\"{ry}", spot(r.rect), n(rx));
    }
    format!("path d=\"{}\"", path(&r.path()))
}
pub(crate) fn path(all: &[Seg]) -> String {
    let mut out = String::new();
    let mut put = |c: char, v: &[f32]| {
        out.push(c);
        for (i, v) in v.iter().enumerate() {
            let s = n(*v);
            if i > 0 && !s.starts_with('-') {
                out.push(' ')
            }
            out.push_str(&s)
        }
    };
    for s in plain(all).iter() {
        match *s {
            Seg::M(x, y) => put('M', &[x, y]),
            Seg::L(x, y) => put('L', &[x, y]),
            Seg::Q(a, b, x, y) | Seg::K(a, b, _, x, y) => put('Q', &[a, b, x, y]),
            Seg::C(a, b, c, d, x, y) => put('C', &[a, b, c, d, x, y]),
            Seg::Z => put('Z', &[]),
        }
    }
    out
}
/// How long the edge of a box is.
pub(crate) fn round_length(r: &Round) -> f32 {
    let corners: f32 = r.radii.iter().map(|c| (c[0] + c[1]) * 0.2146).sum();
    2.0 * (r.rect[2] + r.rect[3]) - corners
}
/// The dashes of a line this long: how far each goes, and how far apart they are.
pub(crate) fn dashes(e: &Edge, length: f32) -> Option<(f32, f32)> {
    let (dash, gap) = match e.line {
        Line::Solid => return None,
        Line::Dashed => {
            let d = e.width * if e.width >= 3.0 { 2.0 } else { 3.0 };
            (d, d)
        }
        Line::Dotted => (0.0, e.width * 2.0),
    };
    // It ends as it starts.
    let whole = length - if dash > 0.0 { dash } else { e.width };
    let count = (whole / (dash + gap)).round().max(1.0);
    Some((dash, (whole / count - dash).max(0.1)))
}
fn line_of(e: &Edge, length: f32) -> String {
    let mut out = paint("stroke", "stroke-opacity", e.color.0) + &format!(" stroke-width=\"{}\"", n(e.width));
    if let Some((d, g)) = dashes(e, length) {
        out.push_str(&format!(" stroke-dasharray=\"{} {}\"", n(d), n(g)));
        if d == 0.0 {
            out.push_str(&format!(" stroke-linecap=\"round\" stroke-dashoffset=\"{}\"", n(-e.width / 2.0)))
        }
    }
    out
}
fn covers(a: Rect, b: Rect) -> bool {
    a[0] <= b[0] + 0.01 && a[1] <= b[1] + 0.01 && a[0] + a[2] >= b[0] + b[2] - 0.01 && a[1] + a[3] >= b[1] + b[3] - 0.01
}
/// Whether a box is all in another, whose corners take nothing of it.
fn holds(a: Round, b: Rect) -> bool {
    a.is_square() && covers(a.rect, b)
}
fn png(b: &Bitmap) -> Option<String> {
    Some(format!("data:image/png;base64,{}", base64(&write_picture(b, Format::Png, 1.0).ok()?)))
}
