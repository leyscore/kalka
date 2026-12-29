// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Files let go on the window, or pasted: pictures, videos and drawings are put on the canvas, documents open in tabs.
use crate::bell::Tone;
use crate::design::pictures::named;
use crate::proto::lottie;
use crate::{Kalka, t};
use kalka_doc::{NONE, escape_attr, name};
use kalka_edit::PasteTo;
use kalka_style::Fill;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, channel};

/// Files the canvas takes. The others are opened, and it is said when they cannot be.
pub(crate) const PLACED: [&str; 8] = ["png", "jpg", "jpeg", "webp", "gif", "avif", "svg", "bmp"];
pub(crate) const VIDEOS: [&str; 5] = ["mp4", "mov", "m4v", "webm", "ogv"];
const MOST_BYTES: u64 = 200 << 20;

/// Something about to be on the canvas.
struct Item {
    html: String,
    w: f32,
    h: f32,
    /// What it shows, by its name in the document.
    files: Vec<(String, Vec<u8>)>,
}
struct Got {
    tab: u64,
    at: Option<(f32, f32)>,
    items: Vec<Item>,
    /// Layers copied in Figma, and where they go.
    figma: Option<(kalka_fig::Clip, PasteTo)>,
    /// Layers copied in another document, whose files are here now, and where they go.
    clips: Option<(kalka_edit::Clips, PasteTo)>,
    /// Layers written as design JSX, with their icons, and where they go.
    drawing: Option<(kalka_jsx::Drawing, PasteTo)>,
    wrong: Option<&'static str>,
}
impl Got {
    fn new(tab: u64, at: Option<(f32, f32)>) -> Got {
        Got { tab, at, items: vec![], figma: None, clips: None, drawing: None, wrong: None }
    }
}
#[derive(Default)]
pub(crate) struct State(Vec<Receiver<Got>>);

/// What to read.
enum Source {
    File(PathBuf),
    /// And what it is called.
    Shape(kalka_solid::Shape, String),
    /// Four bytes a pixel.
    Pixels(u32, u32, Vec<u8>),
}

fn ending(p: &Path) -> String {
    p.extension().unwrap_or_default().to_string_lossy().to_ascii_lowercase()
}
pub(crate) fn is_placed(p: &Path) -> bool {
    let end = ending(p);
    (PLACED.contains(&&*end) || VIDEOS.contains(&&*end) || kalka_solid::ENDS.contains(&&*end) || lottie::ENDS.contains(&&*end)) && !kalka_here::is_dir(&p)
}

/// Brings files of a document in another. Those that go by another name there, with it.
pub(crate) fn bring_files(wanted: &[String], from: &crate::files::Files, here: &crate::files::Files) -> std::collections::HashMap<String, String> {
    let mut names = std::collections::HashMap::new();
    for file in wanted {
        let Some(bytes) = from.read(file) else { continue };
        // Another picture may go by that name there.
        let other = here.has(file) && here.read(file).is_some_and(|b| b != bytes);
        let to = if other { kalka_files::asset_path(&bytes) } else { file.clone() };
        if !here.has(&to) {
            here.add(&to, &bytes)
        }
        if other {
            names.insert(file.clone(), to);
        }
    }
    names
}

impl Kalka {
    /// `at` is on the canvas; without one, where a paste would go.
    pub(crate) fn drop_files(&mut self, files: Vec<PathBuf>, at: Option<(f32, f32)>) {
        let can = self.now().canvas.is_some();
        let (heard, files): (Vec<_>, Vec<_>) = files.into_iter().partition(|p| can && crate::proto::sounds::is_one(p));
        if !heard.is_empty() {
            crate::proto::sounds::add(self, heard)
        }
        let (placed, opened): (Vec<_>, Vec<_>) = files.into_iter().partition(|p| can && is_placed(p));
        self.place(placed.into_iter().map(Source::File).collect(), at);
        for p in opened {
            self.open(&p)
        }
    }
    /// The picture or the files in the clipboard, when there are some. `false` when there are not.
    pub(crate) fn paste_files(&mut self, files: Vec<PathBuf>, at: Option<(f32, f32)>) -> bool {
        let some = !files.is_empty();
        self.drop_files(files, at);
        some
    }
    pub(crate) fn paste_pixels(&mut self, (w, h, pixels): (u32, u32, Vec<u8>), at: Option<(f32, f32)>) {
        self.place(vec![Source::Pixels(w, h, pixels)], at)
    }
    /// Layers copied in Figma, when the clipboard has some. `false` when it has not.
    pub(crate) fn paste_figma(&mut self, html: Option<String>, to: PasteTo) -> bool {
        let Some(html) = html.filter(|h| kalka_fig::is_copied(h)) else { return false };
        let (tell, got) = channel();
        let (wake, tab) = (self.wake.clone(), self.now().care.id);
        // As deep as the layers are.
        let read = move || {
            let mut g = Got::new(tab, None);
            match kalka_fig::copied(&html) {
                Ok(c) => g.figma = Some((c, to)),
                Err(_) => g.wrong = Some("What was copied in Figma could not be read"),
            }
            tell.send(g).ok();
            wake()
        };
        if kalka_here::thread::Builder::new().stack_size(64 << 20).spawn(read).is_ok() {
            self.drops.0.push(got)
        }
        true
    }
    /// Pastes layers that were copied in Kalka, once the document has the files that they show.
    pub(crate) fn paste_clips(&mut self, text: String, to: PasteTo) {
        let clips = std::mem::take(&mut self.clips);
        let wanted = clips.0.files_for(&self.now().edit).to_vec();
        let Some(from) = clips.1.clone().filter(|_| !wanted.is_empty() && clips.0.is(&text)) else {
            let ours = clips.0.is(&text);
            if ours || !self.paste_code(&text, to) {
                self.now_mut().with_sight(|e, s| e.paste(s, &clips.0, &text, to));
            }
            self.clips = clips;
            return;
        };
        let (all, here) = (clips.0.clone(), self.now().files.clone());
        self.clips = clips;
        let (tell, got) = channel();
        let (wake, tab) = (self.wake.clone(), self.now().care.id);
        kalka_here::thread::spawn(move || {
            let names = bring_files(&wanted, &from, &here);
            let clips = if names.is_empty() { all } else { all.with_files(&names) };
            tell.send(Got { clips: Some((clips, to)), ..Got::new(tab, None) }).ok();
            wake()
        });
        self.drops.0.push(got)
    }
    /// Layers copied as design JSX, here or by an agent. `false` when the words are something else.
    fn paste_code(&mut self, text: &str, to: PasteTo) -> bool {
        let text = text.trim();
        if !kalka_jsx::begins(text) {
            return false;
        }
        let d = &self.now().edit.doc;
        let beside = self.now().edit.one().filter(|i| !d.is_artboard(*i));
        let around = beside.map_or(kalka_jsx::Flow::None, |i| kalka_jsx::around(d, i));
        let Ok(mut drawing) = kalka_jsx::read(text, &kalka_jsx::Parts::variables(&kalka_jsx::Document, d), around) else { return false };
        if kalka_jsx::missing(d, &kalka_jsx::Document, &drawing).first().is_some() {
            return false;
        }
        let names = drawing.dress(&[]);
        if names.is_empty() {
            self.now_mut().put_drawing(drawing, to);
            return true;
        }
        let (tell, got) = channel();
        let (wake, tab) = (self.wake.clone(), self.now().care.id);
        kalka_here::thread::spawn(move || {
            drawing.dress(&crate::code::live::icons(&names));
            tell.send(Got { drawing: Some((drawing, to)), ..Got::new(tab, None) }).ok();
            wake()
        });
        self.drops.0.push(got);
        true
    }
    pub(crate) fn place_shape(&mut self, s: kalka_solid::Shape) {
        self.place(vec![Source::Shape(s, t(s.label()).into())], None)
    }
    fn place(&mut self, all: Vec<Source>, at: Option<(f32, f32)>) {
        if all.is_empty() {
            return;
        }
        let (tell, got) = channel();
        let (wake, tab) = (self.wake.clone(), self.now().care.id);
        kalka_here::thread::spawn(move || {
            let mut g = Got::new(tab, at);
            for s in all {
                match read(s) {
                    Ok(i) => g.items.push(i),
                    Err(words) => g.wrong = Some(words),
                }
            }
            tell.send(g).ok();
            wake()
        });
        self.drops.0.push(got)
    }
    /// Once a frame: puts what was read where it goes.
    pub(crate) fn take_drops(&mut self) {
        let mut done = vec![];
        self.drops.0.retain(|r| match r.try_recv() {
            Ok(g) => {
                done.push(g);
                false
            }
            Err(e) => e == std::sync::mpsc::TryRecvError::Empty,
        });
        for g in done {
            if let Some(words) = g.wrong {
                self.say_so(Tone::Wrong, t(words).into())
            }
            if let Some((d, to)) = g.drawing {
                if let Some(tab) = self.tabs.iter_mut().find(|t| t.care.id == g.tab) {
                    tab.put_drawing(d, to)
                }
                continue;
            }
            if let Some((c, to)) = g.figma {
                if let Some(tab) = self.tabs.iter_mut().find(|t| t.care.id == g.tab) {
                    let all: Vec<(&str, kalka_gfx::Rect)> = c.layers.iter().map(|l| (&*l.html, l.rect)).collect();
                    let frames = c.layers.iter().all(|l| l.frame);
                    tab.with_sight(|e, s| e.paste_layers(s, &all, frames, to));
                }
                if c.lacks_pictures {
                    self.say_so(Tone::Hint, t("Figma does not copy pictures. Open the .fig file to have them.").into())
                }
                continue;
            }
            if let Some((c, to)) = g.clips {
                if let Some(tab) = self.tabs.iter_mut().find(|t| t.care.id == g.tab) {
                    tab.with_sight(|e, s| e.paste(s, &c, "", to));
                }
                continue;
            }
            let Some(tab) = self.tabs.iter_mut().find(|t| t.care.id == g.tab).filter(|_| !g.items.is_empty()) else { continue };
            for (name, bytes) in g.items.iter().flat_map(|i| &i.files) {
                tab.files.add(name, bytes)
            }
            let all: Vec<(&str, f32, f32)> = g.items.iter().map(|i| (&*i.html, i.w, i.h)).collect();
            tab.with_sight(|e, s| e.place(s, &all, g.at));
        }
    }
}

fn read(s: Source) -> Result<Item, &'static str> {
    const NOT: &str = "This file is not an image Kalka can show";
    let (bytes, title) = match s {
        Source::Shape(s, title) => return solid(crate::design::space::From::Shape(s), &title),
        Source::File(p) if kalka_solid::ENDS.contains(&&*ending(&p)) => {
            let title = p.file_stem().unwrap_or_default().to_string_lossy().into_owned();
            return solid(crate::design::space::From::File(p), &title);
        }
        Source::File(p) if lottie::ENDS.contains(&&*ending(&p)) => {
            let (html, (w, h), files) = lottie::layer(&p, &p.file_stem().unwrap_or_default().to_string_lossy())?;
            return Ok(Item { html, w, h, files });
        }
        Source::File(p) if VIDEOS.contains(&&*ending(&p)) => return video(&p),
        Source::File(p) => {
            if kalka_here::fs::metadata(&p).map_err(|_| "This file cannot be read")?.len() > MOST_BYTES {
                return Err("This image is too large");
            }
            (kalka_here::fs::read(&p).map_err(|_| "This file cannot be read")?, p.file_stem().unwrap_or_default().to_string_lossy().into_owned())
        }
        Source::Pixels(w, h, px) => {
            let i = image::RgbaImage::from_raw(w, h, px).ok_or(NOT)?;
            let mut out = std::io::Cursor::new(vec![]);
            i.write_to(&mut out, image::ImageFormat::Png).map_err(|_| NOT)?;
            (out.into_inner(), "Image".into())
        }
    };
    let mut called = String::new();
    escape_attr(&mut called, &title);
    let (file, bytes) = named(bytes)?;
    if file.ends_with(".svg") {
        let text = String::from_utf8_lossy(&bytes);
        let from = text.find("<svg").ok_or(NOT)?;
        let to = text.rfind("</svg>").map_or(text.len(), |i| i + 6);
        let (html, w, h) = drawing(&text[from..to.max(from)], &called);
        return Ok(Item { html, w, h, files: vec![] });
    }
    let (w, h) = size_of(&bytes).ok_or(NOT)?;
    let html = format!("<div data-kalka-type=\"rectangle\" {}=\"{called}\" style=\"width: {w}px; height: {h}px; background-image: url(../{file}); background-size: cover; background-position: center; background-repeat: no-repeat\"></div>", name::KALKA_NAME.text());
    Ok(Item { html, w: w as f32, h: h as f32, files: vec![(file, bytes)] })
}
/// An object in space, with its first picture.
fn solid(from: crate::design::space::From, title: &str) -> Result<Item, &'static str> {
    let (html, side, files) = crate::design::space::layer(from, title)?;
    Ok(Item { html, w: side, h: side, files })
}
/// A layer painted with a video: CSS shows its poster.
fn video(p: &Path) -> Result<Item, &'static str> {
    let b = crate::design::reel::bring(p)?;
    let mut fill = Fill::default();
    fill.set_clip(crate::design::reel::clip_name(&b.clip.0), format!("../{}", b.poster.0));
    let (mut called, mut props) = (String::new(), String::new());
    escape_attr(&mut called, &p.file_stem().unwrap_or_default().to_string_lossy());
    escape_attr(&mut props, &serde_json::json!({ "fills": [fill.to_json()] }).to_string());
    let (w, h) = b.size;
    let html = format!("<div data-kalka-type=\"rectangle\" {}=\"{called}\" {}=\"{props}\" style=\"width: {w}px; height: {h}px; background-image: url(../{}); background-size: cover; background-position: center; background-repeat: no-repeat\"></div>", name::KALKA_NAME.text(), name::KALKA_PROPS.text(), b.poster.0);
    Ok(Item { html, w: w as f32, h: h as f32, files: vec![b.clip, b.poster] })
}
impl crate::Tab {
    /// Draws what design JSX says: beside the layer that is picked, or as frames of the page.
    fn put_drawing(&mut self, to: kalka_jsx::Drawing, at: PasteTo) {
        let e = &mut self.edit;
        e.stop();
        e.end_typing();
        let body = e.body();
        let size = to.roots.first().map_or((0.0, 0.0), |r| to.layers[*r].size());
        let mid = e.camera.to_canvas(e.view.0 / 2.0, e.view.1 / 2.0);
        let (x, y) = match at {
            PasteTo::Point(x, y) => (x, y),
            PasteTo::Around(x, y) => (x - size.0 / 2.0, y - size.1 / 2.0),
            _ => (mid.0 - size.0 / 2.0, mid.1 - size.1 / 2.0),
        };
        let beside = e.one().filter(|i| !e.doc.is_artboard(*i) && !matches!(at, PasteTo::Point(..) | PasteTo::Around(..)));
        let d = &mut e.doc;
        let (parent, before) = beside.map_or((body, NONE), |i| (d.parent(i).unwrap_or(body), d.next(i).unwrap_or(NONE)));
        d.begin("Paste");
        let spot = kalka_jsx::Spot { parent, before, x: x.round(), y: y.round() };
        let (drawn, _) = kalka_jsx::draw(d, &kalka_jsx::Document, &kalka_jsx::Drawn::default(), to, spot);
        if let Some(old) = beside.filter(|_| at == PasteTo::Replace) {
            d.remove(old)
        }
        d.commit();
        let ids: Vec<_> = drawn.drawing.roots.iter().filter_map(|r| drawn.nodes[*r]).filter(|i| d.is_layer(*i)).collect();
        e.pick(ids)
    }
}
/// How large a picture shows, turned as its camera says.
fn size_of(b: &[u8]) -> Option<(u32, u32)> {
    use image::ImageDecoder;
    if let Some(i) = b.windows(4).take(4096).position(|w| w == b"ispe") {
        let n = |at: usize| Some(u32::from_be_bytes(b.get(at..at + 4)?.try_into().ok()?));
        return Some((n(i + 8)?, n(i + 12)?)).filter(|s| s.0 > 0 && s.1 > 0);
    }
    let mut d = image::ImageReader::new(std::io::Cursor::new(b)).with_guessed_format().ok()?.into_decoder().ok()?;
    let (w, h) = d.dimensions();
    let turned = d.orientation().map_or(1, |o| o.to_exif()) >= 5;
    Some(if turned { (h, w) } else { (w, h) })
}
/// A drawing as a layer: its size said in its style, and its name.
fn drawing(svg: &str, called: &str) -> (String, f32, f32) {
    let head = &svg[..svg.find('>').unwrap_or(svg.len())];
    let said = |n: &str| {
        let i = head.match_indices(n).map(|m| m.0).find(|i| head[..*i].ends_with(|c: char| c.is_whitespace()) && head[i + n.len()..].trim_start().starts_with('='))?;
        let rest = head[i + n.len()..].trim_start()[1..].trim_start();
        let q = rest.chars().next().filter(|c| matches!(c, '"' | '\''))?;
        rest[1..].split(q).next()
    };
    let long = |n: &str| said(n).filter(|v| !v.ends_with('%')).and_then(|v| v.trim_end_matches("px").trim().parse::<f32>().ok()).filter(|v| *v > 0.0);
    let seen: Vec<f32> = said("viewBox").unwrap_or("").split([' ', ',']).filter_map(|v| v.parse().ok()).collect();
    let ratio = if let [_, _, w, h] = seen[..] && w > 0.0 && h > 0.0 { Some((w, h)) } else { None };
    let (w, h) = match (long("width"), long("height"), ratio) {
        (Some(w), Some(h), _) => (w, h),
        (Some(w), None, Some(r)) => (w, w * r.1 / r.0),
        (None, Some(h), Some(r)) => (h * r.0 / r.1, h),
        (_, _, Some(r)) => r,
        _ => (300.0, 150.0),
    };
    let look = said("style").unwrap_or("");
    // The first of two attributes of one name is the one that is read.
    let own = format!("<svg {}=\"{called}\" style=\"display: block; width: {w}px; height: {h}px; {look}\"", name::KALKA_NAME.text());
    (svg.replacen("<svg", &own, 1), w, h)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn design_jsx_is_pasted_as_layers() {
        let mut d = kalka_files::blank();
        d.start_history();
        let mut k = Kalka::new(std::sync::Arc::new(|| {}));
        k.add(crate::Tab::new(d, None));
        k.paste_clips("<frame name=\"Card\" w={300} h={100} bg=\"#ff0000\"><text size={16}>Hello</text></frame>".into(), PasteTo::Usual);
        let e = &k.now().edit;
        let card = e.one().expect("what is pasted is picked");
        assert!(e.doc.is_artboard(card) && e.doc.layer_name(card) == "Card", "{}", e.doc.outer_html(card));
        assert_eq!(e.doc.text_of(card).trim(), "Hello");
        assert_eq!(e.doc.style(card, "width"), "300px");
        // HTML and drawings stay what they are.
        assert!(!k.paste_code("<svg width=\"10\" height=\"10\"></svg>", PasteTo::Usual) && !k.paste_code("<div>Hello</div>", PasteTo::Usual))
    }
    #[test]
    fn a_drawing_says_its_size() {
        let (html, w, h) = drawing("<svg xmlns='x' stroke-width=\"9\" viewBox=\"0 0 24 12\" height='6'><path/></svg>", "Mark");
        assert_eq!((w, h), (12.0, 6.0));
        assert!(html.starts_with("<svg data-kalka-name=\"Mark\" style=\"display: block; width: 12px; height: 6px; \" xmlns"), "{html}");
        assert_eq!((drawing("<svg></svg>", "").1, drawing("<svg width='100%' viewBox='0,0,8,8'></svg>", "").1), (300.0, 8.0));
    }
}
