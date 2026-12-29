// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pictures of frames, made on a thread that is not the window's.
use crate::checks::{self, Alone};
use crate::desk::{Answer, Desk};
use crate::read::part;
use kalka_canvas::{Eyes, STACK, Shot};
use kalka_doc::{Id, name};
use kalka_gfx::Rect;
use kalka_lint::Setup;
use std::collections::{HashMap, HashSet};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::mpsc::{Sender, channel};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Want {
    Picture,
    /// Closer, to read small text.
    Large,
    /// A picture, and what is wrong in the frame.
    Review,
    /// The same for one who did not draw it.
    Judge,
    /// Only what is wrong, down to the advice.
    Check,
}

struct One {
    board: Id,
    /// Only this layer of it.
    of: Option<Id>,
    title: String,
    look: Shot,
    /// How agents name its layers.
    ids: HashMap<Id, Arc<str>>,
    /// The frame in a document of its own, for the checks.
    alone: Option<Alone>,
    /// On a page made elsewhere, only what was written is checked: the rest is as the site has it.
    only: Option<HashSet<Id>>,
}
/// Frames to look at, taken out of the document.
pub struct Shoot {
    all: Vec<One>,
    want: Want,
    text: String,
    /// The checks the person chose.
    rules: Setup,
}

impl Shoot {
    pub(crate) fn new(desk: &dyn Desk, what: &[(Id, Option<Id>)], want: Want, text: String) -> Shoot {
        let d = desk.doc();
        let one = |(board, of): &(Id, Option<Id>)| {
            let is_checked = matches!(want, Want::Review | Want::Judge | Want::Check);
            let ids = if is_checked { d.walk(*board).filter_map(|i| Some((i, d.node(i).attrs().iter().find(|a| a.name == name::KALKA_ID)?.value.clone()))).collect() } else { HashMap::new() };
            One { board: *board, of: *of, title: d.layer_name(of.unwrap_or(*board)), look: Shot::at(d, *board, desk.load()), ids, alone: is_checked.then(|| Alone::new(d, *board)), only: of.filter(|_| is_checked).map(|i| d.walk(i).collect()) }
        };
        Shoot { all: what.iter().map(one).collect(), want, text, rules: Setup::default() }
    }
    /// Opens, paints and checks. On a thread with [`STACK`] only.
    pub fn take(self) -> Answer {
        let mut out = Answer::said(self.text);
        let several = self.all.len() > 1;
        for o in self.all {
            let eyes = o.look.open();
            let seen = eyes.seen();
            let Some(r) = part(&seen, o.of.unwrap_or(o.board)) else {
                add(&mut out.text, &format!("{:?} is not visible: it, or what holds it, is hidden or empty.", o.title));
                continue;
            };
            let pieces = pieces(r, self.want, several);
            if self.want != Want::Check && (several || pieces.len() > 1) {
                add(&mut out.text, &format!("{:?}, {}×{}{}", o.title, r.w.round(), r.h.round(), if pieces.len() > 1 { format!(", in {} pictures from top to bottom", pieces.len()) } else { String::new() }))
            }
            for (p, scale) in pieces.into_iter().filter(|_| self.want != Want::Check) {
                out.pictures.push(jpeg(&eyes, p, scale))
            }
            let mut problems = if o.alone.is_some() { checks::of(&eyes, &seen, o.board, &o.ids, o.only.as_ref()) } else { vec![] };
            if let Some(a) = o.alone {
                problems.extend(a.issues(&eyes, &self.rules, o.only.as_ref(), self.want == Want::Check))
            }
            if self.want == Want::Check {
                let problems = checks::few(problems, checks::ALL);
                add(&mut out.text, &if problems.is_empty() { format!("{:?}: the checks find nothing.", o.title) } else { format!("{:?}:\n{}", o.title, problems.join("\n")) });
                continue;
            }
            let problems = checks::few(problems, checks::MOST);
            if self.want == Want::Judge {
                if !problems.is_empty() {
                    add(&mut out.text, &format!("Measured in {:?}:\n{}", o.title, problems.join("\n")))
                }
            }
            if self.want == Want::Review {
                // Never says more than what was looked at: a page may give no lines of text.
                let fine = if seen.iter().any(|s| s.words) { "Nothing is cut or overlapping, and the checks find nothing." } else { "No file is missing. Text that is cut or overlaps was not looked for: see the picture." };
                add(&mut out.text, &if problems.is_empty() { format!("{fine} If the picture is right, you are done: no other call is needed.") } else { format!("Look at these, and fix those that are mistakes with one batch_update:\n{}", problems.join("\n")) })
            }
        }
        out
    }
}
fn add(to: &mut String, line: &str) {
    if !to.is_empty() {
        to.push('\n')
    }
    to.push_str(line)
}

/// How a layer is shown: whole when it can be read so, in up to three pieces when it is tall. A model
/// counts a picture by its surface, 750 pixels for a token, and shrinks one longer than 1568.
fn pieces(r: Rect, want: Want, several: bool) -> Vec<(Rect, f32)> {
    let (wide, tall) = match want {
        Want::Large => (1400.0, 1400.0),
        _ if several && want != Want::Judge => (640.0, 900.0),
        _ => (1000.0, 1200.0),
    };
    let most = if want == Want::Large { 2.0 } else { 1.0 };
    let fit = (wide / r.w.max(1.0)).min(most);
    let n = if several && want != Want::Judge { 1.0 } else { (r.h * fit / tall).ceil().clamp(1.0, 3.0) };
    let scale = fit.min(tall * n / r.h.max(1.0)).max(0.02);
    let h = r.h / n;
    (0..n as usize).map(|i| (Rect::new(r.x, r.y + h * i as f32, r.w, h), scale)).collect()
}

fn jpeg(eyes: &Eyes, part: Rect, scale: f32) -> Vec<u8> {
    let (w, h, px) = eyes.picture(part, scale);
    let rgb: Vec<u8> = px.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
    let mut out = vec![];
    // A picture that cannot be written is an empty one, never a stop.
    let _ = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 88).encode(&rgb, w, h, image::ExtendedColorType::Rgb8);
    out
}

type Then = Box<dyn FnOnce(Answer) + Send>;

/// The thread that takes pictures, one at a time.
#[derive(Default)]
pub struct Studio {
    /// The checks the person chose: a frame is held to them too.
    pub rules: Setup,
    line: Option<Sender<(Shoot, Then)>>,
}
impl Studio {
    /// Takes the pictures, then gives the answer to `then`, on the studio's thread.
    pub fn take(&mut self, mut s: Shoot, then: impl FnOnce(Answer) + Send + 'static) {
        let line = self.line.get_or_insert_with(|| {
            let (line, jobs) = channel::<(Shoot, Then)>();
            let run = move || {
                for (s, then) in jobs {
                    // The engine is young: a page it fails on is an answer like another.
                    then(catch_unwind(AssertUnwindSafe(|| s.take())).unwrap_or_else(|_| Answer::refused("The picture could not be made: the engine failed on this frame. The document is as it was written.")))
                }
            };
            kalka_here::thread::Builder::new().name("studio".into()).stack_size(STACK).spawn(run).expect("a thread starts");
            line
        });
        s.rules = self.rules.clone();
        let _ = line.send((s, Box::new(then)));
    }
}
