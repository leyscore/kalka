// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The code and the canvas, each following the other. Code is read, checked and made away from the window.
use super::{Source, State};
use crate::{Kalka, Tab, words::say};
use kalka_canvas::Canvas;
use kalka_doc::{Doc, Id, NONE};
use kalka_export::{Excerpt, Format, Options, Root};
use kalka_jsx::{Code as Written, Document, Drawing, Drawn, Flag, Flow, Language, Parts, Spot, Tint, Token};
use kalka_jsx::component;
use kalka_net::{Ask, Net};
use kalka_parts::code::coded_around;
use kalka_ui::Cx;
use std::sync::mpsc::{Receiver, TryRecvError};
use std::time::Duration;

/// Typing is drawn after a pause this long, and at least this often while it goes on.
const PAUSE: f64 = 0.35;
const LONGEST: f64 = 1.0;
/// The code of layers that change on the canvas is made again no more often than this.
const EVERY: f64 = 0.12;
/// Design JSX is written on the window's thread: no more layers than it takes no time for.
const MOST: usize = 4000;

/// What the code on show was made for.
#[derive(Clone, PartialEq, Debug)]
pub struct Shown {
    tab: u64,
    page: Id,
    picked: Vec<Id>,
    source: Source,
    /// The component whose own code it is.
    component: Option<Id>,
}
/// How the last drawing of what was typed went.
#[derive(Clone, PartialEq, Debug, Default)]
pub enum Went {
    #[default]
    Idle,
    Updating,
    Live,
    Failed(String),
}
/// Code made from layers, away from the window.
pub struct Made(Result<(String, Vec<Tint>), &'static str>);
/// What was typed, read.
pub struct Heard {
    version: u64,
    /// The code before anything was typed, the first time.
    was: Option<Drawing>,
    /// Or what is wrong, after its line.
    now: Result<Drawing, (usize, String)>,
    flags: Vec<Flag>,
}

/// Where the layers of a text come from and go to.
#[derive(Default)]
pub struct Live {
    pub shown: Option<Shown>,
    /// The state of the document the code says.
    rev: u64,
    /// When to make it again.
    due: Option<f64>,
    made: Option<Receiver<Made>>,
    /// As the layers gave it, before anything was typed.
    written: Written,
    /// What the canvas has of what was typed.
    drawn: Option<Drawn>,
    /// The person typed in it since it was made.
    pub typed: bool,
    pub went: Went,
    /// When what was typed is to be drawn, and when the first of it came.
    pause: Option<(f64, f64)>,
    heard: Option<Receiver<Heard>>,
    /// Read, but for the drawings of its icons.
    waiting: Option<Drawing>,
    icons: Vec<(String, String)>,
    asked: Option<Receiver<Vec<(String, Came)>>>,
    /// The code of a component waits for its icons.
    dressed: bool,
    /// Names no icon has.
    absent: Vec<String>,
    /// How many steps there were before the one this typing makes, and the document after it.
    step: Option<(usize, u64)>,
}

impl Live {
    /// The text was changed by the person.
    pub fn heard(&mut self, now: f64) {
        (self.typed, self.went) = (true, Went::Updating);
        let first = self.pause.map_or(now, |p| p.1);
        self.pause = Some(((now + PAUSE).min(first + LONGEST), first))
    }
    /// Back to what the layers say.
    pub fn reset(&mut self) {
        *self = Live { icons: std::mem::take(&mut self.icons), ..Live::default() }
    }
    /// The component whose code it is.
    pub fn component(&self) -> Option<Id> {
        self.shown.as_ref()?.component
    }
    /// The layer that the element beginning at `at` draws.
    pub fn layer_of(&self, at: usize) -> Option<Id> {
        match &self.drawn {
            Some(d) => d.nodes[d.drawing.layers.iter().position(|l| l.at == at)?],
            None if self.typed => None,
            None => self.written.starts.iter().position(|s| *s == Some(at)).map(|i| self.written.nodes[i]),
        }
    }
}
fn took<T>(r: &mut Option<Receiver<T>>) -> Option<T> {
    match r.as_ref()?.try_recv() {
        Ok(v) => {
            *r = None;
            Some(v)
        }
        Err(TryRecvError::Disconnected) => {
            *r = None;
            None
        }
        Err(TryRecvError::Empty) => None,
    }
}

/// The picked layers in the order of the document, those inside another left out.
fn chosen(t: &Tab) -> Vec<Id> {
    let d = &t.edit.doc;
    let mut v: Vec<Id> = t.edit.picked().iter().copied().filter(|i| d.is_layer(*i) && !d.up(*i).skip(1).any(|u| t.edit.is_picked(u))).collect();
    if v.len() > 1 {
        let all: std::collections::HashSet<Id> = v.drain(..).collect();
        v = d.walk(t.edit.body()).filter(|i| all.contains(i)).collect()
    }
    v
}
/// The component that code draws, when that is what is picked: itself, a layer of it, or an instance.
fn coded(t: &Tab) -> Option<Id> {
    let (d, id) = (&t.edit.doc, t.edit.one()?);
    crate::parts::coded_of(d, id).or_else(|| coded_around(d, id)).or_else(|| kalka_parts::instance_of(d, id).and_then(|i| crate::parts::coded_of(d, i)))
}
/// The code of a component by itself, rather than of layers.
fn is_component(text: &str) -> bool {
    text.contains("export default function") || text.contains("export default (") || text.contains("export default {")
}
/// Layers with their places on the canvas; those that do not show have none.
fn roots(d: &Doc, c: &Canvas, ids: &[Id]) -> Vec<Root> {
    ids.iter().filter_map(|i| c.rect_of(d, *i).map(|r| Root { id: *i, rect: [r.x, r.y, r.w, r.h] })).collect()
}

impl Kalka {
    pub(crate) fn source(&self) -> Source {
        Source::named(&self.own.prefs.code)
    }
    /// Before each frame, while the panel shows. `true` when another has to follow at once.
    pub(super) fn follow_layers(&mut self, cx: &mut Cx) {
        let now = cx.time();
        let source = self.source();
        let t = &self.tabs[self.tab];
        let shown = Shown { tab: t.care.id, page: t.edit.body(), picked: chosen(t), source, component: coded(t).filter(|_| source == Source::Jsx) };
        let rev = t.edit.doc.rev();
        let live = &mut self.code.live;
        if live.shown.as_ref() != Some(&shown) {
            live.reset();
            (live.shown, live.due) = (Some(shown), Some(now));
            self.code.drafting = false;
            self.code.flags.clear()
        } else if live.rev != rev {
            // What was typed and does not read yet is kept; what was drawn is what the layers said.
            if live.typed && live.went == Went::Live {
                live.reset();
                live.shown = Some(shown);
                self.code.flags.clear()
            }
            if !self.code.live.typed {
                let due = now + EVERY;
                self.code.live.due.get_or_insert(due);
            }
            self.code.live.rev = rev
        }
        if self.code.live.due.is_some_and(|d| d <= now) && self.code.live.made.is_none() {
            self.code.live.due = None;
            self.make_code()
        }
        if let Some(m) = took(&mut self.code.live.made).filter(|_| !self.code.live.typed) {
            self.show_code(m)
        }
        self.draw_typed(now);
        let live = &self.code.live;
        let next = [live.due, live.pause.map(|p| p.0)].into_iter().flatten().fold(f64::MAX, f64::min);
        if next < f64::MAX {
            cx.again_in((next - now).max(0.0) as f32)
        }
    }
    fn show_code(&mut self, Made(m): Made) {
        let (text, tints) = m.unwrap_or_else(|why| (format!("// {}", crate::t(why)), vec![]));
        self.code.text.set(text);
        self.code.tints = (self.code.text.version, tints)
    }
    /// Makes the code of what is picked.
    fn make_code(&mut self) {
        let t = &self.tabs[self.tab];
        let Some(shown) = &self.code.live.shown else { return };
        let Some(canvas) = &t.canvas else { return };
        let (d, ids) = (&t.edit.doc, shown.picked.clone());
        self.code.live.rev = d.rev();
        if let Some(c) = shown.component {
            self.code.too_many = false;
            return self.code.text.set(kalka_parts::code::code_of(d, c).unwrap_or_default().trim_end().into());
        }
        if ids.is_empty() {
            if !self.code.drafting {
                self.code.text.set(String::new())
            }
            return;
        }
        let format = match shown.source {
            Source::Jsx => {
                if ids.iter().map(|i| d.walk(*i).take(MOST + 1).count()).sum::<usize>() > MOST {
                    self.code.too_many = true;
                    return self.code.text.set(String::new());
                }
                self.code.too_many = false;
                let boxes = |i: Id| canvas.rect_of(d, i).map(|r| [r.x, r.y, r.w, r.h]);
                let w = kalka_jsx::write(d, &ids, &boxes, &Document);
                self.code.text.set(w.text.trim_end().into());
                self.code.live.written = w;
                return;
            }
            Source::Tailwind => Format::Jsx,
            Source::Html => Format::Html,
        };
        self.code.too_many = false;
        let Some(part) = Excerpt::of(d, &roots(d, canvas, &ids)) else { return self.code.text.set(String::new()) };
        let files = t.files.clone();
        self.code.live.made = Some(self.apart(move || {
            let (d, roots) = part.open();
            let made = kalka_export::export(&d, &roots, &|f| files.read(f), &Options { format, fragment: true, ..Options::default() });
            Made(made.map_err(|f| f.0).and_then(|v| {
                let text = String::from_utf8(v.into_iter().next().ok_or("There is nothing to export.")?.bytes).map_err(|_| "There is nothing to export.")?;
                let tints = kalka_jsx::tints(&text, if format == Format::Html { Language::Html } else { Language::Jsx });
                Ok((text.trim_end().into(), tints))
            }))
        }))
    }

    /// Takes what was typed to the canvas, a step at a time: read, given its icons, drawn.
    fn draw_typed(&mut self, now: f64) {
        let live = &mut self.code.live;
        if live.pause.is_some_and(|p| p.0 <= now) && live.asked.is_none() && (live.shown.as_ref().is_some_and(|s| s.component.is_some()) || is_component(self.code.text.text())) {
            live.pause = None;
            self.draw_component()
        }
        let live = &mut self.code.live;
        if live.pause.is_some_and(|p| p.0 <= now) && live.heard.is_none() && live.waiting.is_none() {
            live.pause = None;
            let d = &self.tabs[self.tab].edit.doc;
            let first = live.shown.as_ref().and_then(|s| s.picked.first().copied());
            let around = first.map_or(Flow::None, |i| kalka_jsx::around(d, i));
            let tokens: Vec<Token> = Document.variables(d);
            let was = (live.drawn.is_none() && first.is_some()).then(|| live.written.text.clone());
            let (text, version) = (self.code.text.text().to_string(), self.code.text.version);
            self.code.live.heard = Some(self.apart(move || Heard {
                version,
                was: was.and_then(|w| kalka_jsx::read(&w, &tokens, around).ok()),
                now: kalka_jsx::read(&text, &tokens, around).map_err(|p| (p.line, p.why)),
                flags: kalka_jsx::flags(&text),
            }))
        }
        if let Some(h) = took(&mut self.code.live.heard) {
            let live = &mut self.code.live;
            if h.version == self.code.text.version {
                self.code.flags = h.flags
            }
            if live.drawn.is_none() {
                let picked = live.shown.as_ref().is_some_and(|s| !s.picked.is_empty());
                match h.was {
                    None if !picked => live.drawn = Some(Drawn::default()),
                    Some(drawing) if drawing.layers.len() == live.written.nodes.len() => live.drawn = Some(Drawn { nodes: live.written.nodes.iter().map(|n| Some(*n)).collect(), drawing }),
                    _ => {
                        live.went = Went::Failed(crate::t("These layers cannot be changed as code.").into());
                        return;
                    }
                }
            }
            match h.now {
                Ok(d) => live.waiting = Some(d),
                Err((line, why)) if live.pause.is_none() => live.went = Went::Failed(if line > 1 { say("Line {0}: {1}", &[&line, &why]) } else { why }),
                Err(_) => {}
            }
        }
        if let Some(came) = took(&mut self.code.live.asked) {
            for (name, svg) in came {
                let live = &mut self.code.live;
                match svg {
                    Came::Svg(s) => live.icons.push((name, s)),
                    Came::Nothing => live.absent.push(name),
                    // Asked again with the next words typed.
                    Came::Offline => {
                        (live.waiting, live.dressed) = (None, false);
                        live.went = Went::Failed(crate::t("The icons could not be fetched. Check your connection.").into())
                    }
                }
            }
        }
        if self.code.live.waiting.is_some() && self.code.live.asked.is_none() {
            self.give_icons()
        } else if std::mem::take(&mut self.code.live.dressed) {
            self.draw_component()
        }
    }
    /// Gives a component the code that was typed, or makes it.
    fn draw_component(&mut self) {
        let text = self.code.text.text().to_string();
        let t = &self.tabs[self.tab];
        let d = &t.edit.doc;
        let names: Vec<String> = kalka_parts::components(d).into_iter().map(|c| kalka_parts::component_name(d, c)).collect();
        self.code.flags = kalka_jsx::flags(&text).into_iter().filter(|f| !names.iter().any(|n| *n == text[f.from..f.to])).collect();
        let live = &mut self.code.live;
        let failed = |p: &kalka_jsx::Problem| Went::Failed(if p.line > 1 { say("Line {0}: {1}", &[&p.line, &p.why]) } else { p.why.clone() });
        let about = match component::about(&text) {
            Ok(a) => a,
            Err(p) => return live.went = failed(&p),
        };
        let picked = live.shown.as_ref().map(|s| s.picked.clone()).unwrap_or_default();
        // A component that is not code yet becomes what is typed over it.
        let of = live.shown.as_ref().and_then(|s| s.component).or_else(|| picked.first().copied().filter(|c| picked.len() == 1 && kalka_parts::is_component(d, *c)));
        if of.is_none() && !picked.is_empty() {
            return live.went = Went::Failed(crate::t("Select nothing, or a component, to write the code of one.").into());
        }
        if of.is_some_and(|c| kalka_parts::is_borrowed(d, c)) {
            return live.went = Went::Failed(crate::t("It is changed in its library.").into());
        }
        live.icons.extend(kalka_jsx::icons_in(d, of));
        let less: Vec<String> = about.icons.iter().filter(|n| !live.icons.iter().any(|i| i.0 == **n) && !live.absent.contains(n)).cloned().collect();
        if !less.is_empty() {
            live.dressed = true;
            self.code.live.asked = Some(self.apart(move || ask_icons(&less)));
            return;
        }
        let icons: Vec<(String, String)> = live.icons.iter().filter(|i| about.icons.contains(&i.0)).cloned().collect();
        let t = &mut self.tabs[self.tab];
        let body = t.edit.body();
        t.edit.stop();
        t.edit.end_typing();
        let (x, y) = t.edit.camera.to_canvas(t.edit.view.0 / 2.0, t.edit.view.1 / 2.0);
        let d = &mut t.edit.doc;
        let before = match live.step {
            Some((n, rev)) if rev == d.rev() && d.steps() >= n => n,
            _ => d.steps(),
        };
        let had = d.steps();
        d.reopen(before);
        if !d.is_editing() {
            d.begin("Edit code")
        }
        let done = match of {
            Some(c) => component::set_code(d, c, &text, &icons).map(|_| c),
            None => component::make(d, body, &text, &icons).inspect(|c| {
                let px = |n: &str| kalka_doc::px(d.style(*c, n)).unwrap_or(0.0);
                let (w, h) = (px("width"), px("height"));
                d.set_place(*c, (x - w / 2.0).round(), (y - h / 2.0).round())
            }),
        };
        // What was typed before and drew is kept when this does not.
        if done.is_err() && had == before { d.cancel() } else { d.commit() }
        live.rev = d.rev();
        match done {
            Ok(c) => {
                live.step = Some((before, d.rev()));
                live.went = Went::Live;
                if let Some(s) = &mut live.shown {
                    s.component = Some(c)
                }
                if of.is_none() {
                    t.edit.pick([c]);
                    if let Some(s) = &mut live.shown {
                        s.picked = vec![c]
                    }
                }
            }
            Err(p) => {
                live.step = (had > before).then(|| (before, d.rev()));
                live.went = failed(&p)
            }
        }
        if live.pause.is_some() {
            live.went = Went::Updating
        }
    }
    fn give_icons(&mut self) {
        let live = &mut self.code.live;
        let Some(mut to) = live.waiting.take() else { return };
        let d = &self.tabs[self.tab].edit.doc;
        let here = kalka_jsx::icons_in(d, live.shown.iter().flat_map(|s| s.picked.iter().copied()).filter(|i| d.parent(*i).is_some()));
        to.dress(&here);
        let less = to.dress(&live.icons);
        if let Some(n) = less.iter().find(|n| live.absent.contains(n)) {
            live.went = Went::Failed(say("There is no icon named “{0}”.", &[n]));
            return;
        }
        if !less.is_empty() {
            live.waiting = Some(to);
            self.code.live.asked = Some(self.apart(move || ask_icons(&less)));
            return;
        }
        if let Some((name, _)) = kalka_jsx::missing(d, &Document, &to).first() {
            live.went = Went::Failed(say("There is no component named “{0}”.", &[name]));
            return;
        }
        self.draw(to)
    }
    fn draw(&mut self, to: Drawing) {
        let t = &mut self.tabs[self.tab];
        let live = &mut self.code.live;
        let body = t.edit.body();
        t.edit.stop();
        t.edit.end_typing();
        let from = live.drawn.take().unwrap_or_default();
        // New layers come in the middle of what is in sight.
        let (w, h) = to.roots.first().map_or((0.0, 0.0), |r| to.layers[*r].size());
        let (x, y) = t.edit.camera.to_canvas(t.edit.view.0 / 2.0, t.edit.view.1 / 2.0);
        let (mut x, mut y) = ((x - w / 2.0).round(), (y - h / 2.0).round());
        // What is written after them goes on their right.
        for r in from.drawing.roots.iter().filter_map(|r| t.canvas.as_ref()?.rect_of(&t.edit.doc, from.nodes[*r]?)) {
            if r.right() + 40.0 > x {
                (x, y) = ((r.right() + 40.0).round(), r.y.round())
            }
        }
        let spot = Spot { parent: body, before: NONE, x, y };
        let d = &mut t.edit.doc;
        let before = match live.step {
            Some((n, rev)) if rev == d.rev() && d.steps() >= n => n,
            _ => d.steps(),
        };
        d.reopen(before);
        if !d.is_editing() {
            d.begin("Edit code")
        }
        let (drawn, why) = kalka_jsx::draw(d, &Document, &from, to, spot);
        d.commit();
        (live.rev, live.step) = (d.rev(), Some((before, d.rev())));
        let ids: Vec<Id> = drawn.drawing.roots.iter().filter_map(|r| drawn.nodes[*r]).filter(|i| d.is_layer(*i)).collect();
        live.went = why.map_or(Went::Live, |w| Went::Failed(w.0));
        if live.pause.is_some() {
            live.went = Went::Updating
        }
        live.drawn = Some(drawn);
        if t.edit.picked() != ids {
            t.edit.pick(ids)
        }
        let picked = chosen(t);
        if let Some(s) = &mut self.code.live.shown {
            s.picked = picked
        }
    }
}

/// What a name of an icon gave.
enum Came {
    Svg(String),
    Nothing,
    Offline,
}
/// Those that could be fetched, with their lines.
pub(crate) fn icons(names: &[String]) -> Vec<(String, String)> {
    ask_icons(names).into_iter().filter_map(|(n, c)| if let Came::Svg(s) = c { Some((n, s)) } else { None }).collect()
}
/// Icons from Iconify's public collections. Only their names leave the computer.
fn ask_icons(names: &[String]) -> Vec<(String, Came)> {
    let net = Net::new();
    names.iter().map(|n| (n.clone(), ask_icon(&net, n))).collect()
}
fn ask_icon(net: &Net, name: &str) -> Came {
    match icon_at(net, "https://api.iconify.design", name) {
        Ok(Some(svg)) => Came::Svg(svg),
        Ok(None) => Came::Nothing,
        Err(()) => Came::Offline,
    }
}
/// The lines of an icon, none when it is not there or does more than draw, an error when nobody answers.
pub(crate) fn icon_at(net: &Net, base: &str, name: &str) -> Result<Option<String>, ()> {
    let plain = |s: &str| !s.is_empty() && s.len() < 80 && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    let Some((set, icon)) = name.split_once(':').filter(|(s, i)| plain(s) && plain(i)) else { return Ok(None) };
    let ask = Ask::get(format!("{base}/{set}/{icon}.svg?height=none")).silence(Duration::from_secs(10));
    let Ok(answer) = net.send(ask) else { return Err(()) };
    if answer.status() == 404 {
        return Ok(None);
    }
    let Some(svg) = answer.good().ok().and_then(|a| a.bytes(200_000).ok()) else { return Err(()) };
    Ok(std::str::from_utf8(&svg).ok().and_then(is_drawing))
}
/// An SVG that only draws: nothing in it runs or loads anything.
fn is_drawing(svg: &str) -> Option<String> {
    let svg = svg.trim();
    let low = svg.to_lowercase();
    let runs = ["<script", "<style", "<foreignobject", "<image", "<use", "<a ", "<iframe", "javascript:", "<!", "<?", "url(h", "url('h", "url(\"h"].iter().any(|w| low.contains(w));
    let listens = low.split(|c: char| c.is_whitespace() || c == '"' || c == '\'' || c == '/').any(|w| w.starts_with("on") && w.contains('=') || w.starts_with("href") || w.starts_with("xlink"));
    (low.starts_with("<svg") && low.ends_with("</svg>") && !runs && !listens).then(|| svg.into())
}

impl State {
    /// The colours of the text as it is now.
    pub(super) fn color(&mut self, language: Option<Language>) {
        if self.tints.0 != self.text.version {
            self.tints = (self.text.version, language.map_or(vec![], |l| kalka_jsx::tints(self.text.text(), l)))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::is_drawing;

    #[test]
    fn an_icon_only_draws() {
        assert!(is_drawing("<svg viewBox=\"0 0 24 24\"><path stroke=\"currentColor\" d=\"M1 1\"/></svg>\n").is_some());
        for bad in ["<svg><script>x</script></svg>", "<svg onload=\"x\"></svg>", "<svg><g\nonclick='x'/></svg>", "<svg><image href=\"http://a\"/></svg>", "<p></p>", "<svg><use xlink:href='#a'/></svg>", "<svg/onload=x></svg>"] {
            assert!(is_drawing(bad).is_none(), "{bad}")
        }
    }
}
