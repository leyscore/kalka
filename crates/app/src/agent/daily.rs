// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Daily agents: automatic ones with an hour and days, that work in a document of their own or in one the person
//! chose, while the person does something else. The document opens in a tab nobody is taken to.
//!
//! Nothing runs while the app is closed. What an hour asked for meanwhile begins when the app opens, once,
//! whatever the number of days that went by.
use super::autos::{self, Run};
use super::look;
use crate::{Kalka, state, t, when};
use kalka_doc::name;
use kalka_gfx::{Gpu, Picture};
use kalka_prefs::{Automatic, Fate, When};
use kalka_ui::Cx;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, TryRecvError, channel};
use std::sync::{Arc, Weak};
use kalka_here::Instant;
use std::time::Duration;

/// A computer that slept does not count the time it slept: the clock is read again after this long.
const LOOK: i64 = 60;
/// The picture of a result, in pixels: twice how it is shown.
pub(super) const PICTURE: (u32, u32) = (144, 96);
const SAID_MOST: usize = 160;
const BOARDS_MOST: usize = 12;
/// A document that takes longer to open is not gone to any more.
const PATIENCE: Duration = Duration::from_secs(20);

#[derive(Default)]
pub(crate) struct State {
    begun: Vec<Day>,
    /// The frames to go to once this document is on screen.
    going: Option<(PathBuf, Vec<String>, Instant)>,
    pictures: Vec<Shown>,
}
/// Work on its way to its document.
struct Day {
    agent: Automatic,
    step: Step,
}
enum Step {
    Claims(Receiver<Claim>),
    Opens(PathBuf),
}
enum Claim {
    /// Another window of the app began it.
    Taken,
    /// The document the person chose is not there any more.
    Gone,
    /// Where it works, and whether something is there already.
    At(PathBuf, bool),
}
/// The picture of what an agent made, by the agent and the moment it ended.
struct Shown {
    id: String,
    ended: i64,
    coming: Option<Receiver<Option<Vec<u8>>>>,
    picture: Option<Picture>,
}

// ---- hours

/// Monday is the first bit.
pub(super) fn is_on(a: &Automatic, day: i64) -> bool {
    a.days >> when::weekday(day) & 1 == 1
}
/// The last time it was to begin, until `now`.
fn last(a: &Automatic, now: i64) -> Option<i64> {
    let (d, s) = when::local(now);
    (0..=7).map(|n| d - n).find(|x| is_on(a, *x) && (*x < d || a.at * 60 <= s)).map(|x| when::on_day(x, a.at * 60))
}
/// The next one after `now`.
pub(super) fn next(a: &Automatic, now: i64) -> Option<i64> {
    let (d, s) = when::local(now);
    (0..=7).map(|n| d + n).find(|x| is_on(a, *x) && (*x > d || a.at * 60 > s)).map(|x| when::on_day(x, a.at * 60))
}
fn is_due(a: &Automatic, now: i64) -> bool {
    a.when == When::Daily && last(a, now).is_some_and(|t| t > a.begun)
}

// ---- how each stands

#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Stand {
    /// It has a question, in this conversation.
    Asks(u64),
    /// What it did waits for a look.
    New,
    Working,
    /// The next time it works is all there is to say.
    Rests,
}
pub(super) fn stand(k: &Kalka, a: &Automatic) -> Stand {
    let mine = || k.agents.chats.iter().filter(|c| c.auto.as_ref().is_some_and(|x| x.id == a.id) && c.is_busy());
    if let Some(c) = mine().find(|c| c.asks()) {
        return Stand::Asks(c.number);
    }
    if mine().next().is_some() || k.agents.daily.begun.iter().any(|d| d.agent.id == a.id) || k.agents.autos.waits(&a.id) {
        return Stand::Working;
    }
    if a.fate != Fate::None && !a.seen { Stand::New } else { Stand::Rests }
}
/// Those of the person: first what waits for them, then those at work, then the next to begin.
pub(super) fn all(k: &Kalka) -> Vec<(&Automatic, Stand)> {
    let now = state::now();
    let mut all: Vec<_> = k.own.prefs.automatic.iter().filter(|a| a.when == When::Daily).map(|a| (a, stand(k, a))).collect();
    all.sort_by_key(|(a, s)| match s {
        Stand::Asks(_) => (0, 0),
        Stand::New => (1, -a.ended),
        Stand::Working => (2, a.begun),
        Stand::Rests => (3, next(a, now).unwrap_or(i64::MAX)),
    });
    all
}

fn change(k: &mut Kalka, id: &str, f: impl FnOnce(&mut Automatic)) {
    k.own.prefs.set(|p| if let Some(a) = p.automatic.iter_mut().find(|a| a.id == id) { f(a) })
}
fn failed(k: &mut Kalka, id: &str, why: &str) {
    change(k, id, |a| (a.ended, a.fate, a.said, a.seen, a.boards) = (state::now(), Fate::Failed, why.into(), false, vec![]))
}

// ---- work

/// Begins one now. `hour` is the one that asked for it, which only one window of the app answers to.
pub(super) fn begin(k: &mut Kalka, agent: Automatic, hour: Option<i64>) {
    if k.agents.home.as_os_str().is_empty() || matches!(stand(k, &agent), Stand::Working | Stand::Asks(_)) {
        return;
    }
    change(k, &agent.id, |a| (a.begun, a.fate, a.said, a.seen, a.boards) = (state::now(), Fate::Began, String::new(), true, vec![]));
    let (folder, a) = (k.agents.home.join("daily"), agent.clone());
    let claims = k.apart(move || claim(&folder, &a, hour));
    k.agents.daily.begun.push(Day { agent, step: Step::Claims(claims) })
}
fn claim(folder: &Path, a: &Automatic, hour: Option<i64>) -> Claim {
    let _ = kalka_here::fs::create_dir_all(folder);
    if let Some(h) = hour {
        let (mine, marked) = (format!("{}-", a.id), format!("{}-{h}.begun", a.id));
        for e in kalka_here::fs::read_dir(folder).into_iter().flatten().flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if n.starts_with(&mine) && n.ends_with(".begun") && n != marked {
                let _ = kalka_here::fs::remove_file(e.path());
            }
        }
        let made = kalka_here::fs::OpenOptions::new().write(true).create_new(true).open(folder.join(marked));
        if made.is_err_and(|e| e.kind() == std::io::ErrorKind::AlreadyExists) {
            return Claim::Taken;
        }
    }
    if !a.place.is_empty() {
        let p = PathBuf::from(&a.place);
        return if kalka_here::exists(&p) { Claim::At(p, true) } else { Claim::Gone };
    }
    let own = PathBuf::from(&a.own);
    if !a.own.is_empty() && kalka_here::exists(&own) {
        return Claim::At(own, true);
    }
    // One of an agent that was deleted may have this name.
    let free = (1..1000).map(|n| folder.join(if n == 1 { format!("{}.kalka", a.name) } else { format!("{} {n}.kalka", a.name) })).find(|p| !kalka_here::exists(&p));
    Claim::At(free.unwrap_or_else(|| folder.join(format!("{}.kalka", a.id))), false)
}

/// Before each frame, whatever is on screen.
pub(super) fn follow(k: &mut Kalka, cx: &mut Cx) {
    arrive(k);
    let now = state::now();
    if k.has_ai() && k.own.prefs.automatic.iter().any(|a| a.when == When::Daily) {
        // Without a model they wait for one: programs of the computer are looked for as the app opens.
        let due: Vec<_> = if k.has_model() { k.own.prefs.automatic.iter().filter(|a| is_due(a, now)).cloned().collect() } else { vec![] };
        for a in due {
            let hour = last(&a, now);
            begin(k, a, hour)
        }
        let soon = k.own.prefs.automatic.iter().filter(|a| a.when == When::Daily).filter_map(|a| next(a, now)).min();
        cx.again_in((soon.unwrap_or(i64::MAX).saturating_sub(now)).clamp(1, LOOK) as f32)
    }
    for i in (0..k.agents.daily.begun.len()).rev() {
        match &k.agents.daily.begun[i].step {
            Step::Claims(r) => match r.try_recv() {
                Err(TryRecvError::Empty) => {}
                Err(_) | Ok(Claim::Taken) => _ = k.agents.daily.begun.remove(i),
                Ok(Claim::Gone) => {
                    let d = k.agents.daily.begun.remove(i);
                    failed(k, &d.agent.id, t("Its document is no longer there. Choose another one."))
                }
                Ok(Claim::At(path, exists)) => {
                    let id = k.agents.daily.begun[i].agent.id.clone();
                    if k.agents.daily.begun[i].agent.place.is_empty() {
                        change(k, &id, |a| a.own = path.to_string_lossy().into_owned())
                    }
                    if exists {
                        k.open_quietly(&path);
                        k.agents.daily.begun[i].step = Step::Opens(path)
                    } else {
                        let files = k.new_quietly(path);
                        let d = k.agents.daily.begun.remove(i);
                        work(k, d.agent, files)
                    }
                }
            },
            Step::Opens(path) => {
                if let Some(files) = k.tabs.iter().find(|t| t.path.as_deref() == Some(path)).map(|t| Arc::downgrade(&t.files)) {
                    let d = k.agents.daily.begun.remove(i);
                    work(k, d.agent, files)
                }
            }
        }
    }
}
fn work(k: &mut Kalka, agent: Automatic, files: Weak<crate::files::Files>) {
    k.agents.autos.wait(Run { agent, files, frame: None, shown: false, apart: true })
}
/// The document could not be read.
pub(crate) fn not_opened(k: &mut Kalka, path: &Path) {
    let gone = k.agents.daily.begun.iter().position(|d| matches!(&d.step, Step::Opens(p) if p == path));
    if let Some(i) = gone {
        let d = k.agents.daily.begun.remove(i);
        failed(k, &d.agent.id, t("Its document could not be opened."))
    }
}
/// There is nothing it can look at.
pub(super) fn nothing(k: &mut Kalka, a: &Automatic) {
    if a.when == When::Daily {
        failed(k, &a.id, t("There is no frame to look at in its document."))
    }
}
/// What it is told of where its work goes.
pub(super) fn place(a: &Automatic) -> String {
    let (y, m, d) = when::date(when::today());
    format!(
        "- You come back on the days you were given, in the same document. Today is {y}-{m:02}-{d:02}.\n- All you make goes in one new section named “{}, {y}-{m:02}-{d:02}” (data-kalka-type=\"section\"), under all that is there, with a clear gap.\n- Look at what you made the days before, if anything: never make the same thing twice.\n",
        a.name
    )
}

/// An answer is over, before what it wrote is forgotten. `why` is what stopped it.
pub(super) fn ended(k: &mut Kalka, i: usize, said: Option<&str>, why: Option<String>) {
    let c = &k.agents.chats[i];
    // Once the person goes on with it, it is a conversation like another.
    let Some(a) = c.auto.clone().filter(|a| a.when == When::Daily && c.turns.len() == 1) else { return };
    let Some(n) = k.tabs.iter().position(|t| c.is_of(t)) else { return };
    let said = why.clone().or_else(|| look::verdict(k, c.number)).or_else(|| said.map(String::from)).unwrap_or_default();
    let said: String = said.trim().lines().next().unwrap_or("").chars().take(SAID_MOST).collect();
    let wrote = c.worker.wrote.clone();
    let seen = n == k.tab && !k.is_home();
    let tab = &mut k.tabs[n];
    let d = &mut tab.edit.doc;
    let from = d.rev();
    let boards: Vec<_> = wrote.into_iter().filter(|b| d.has(*b) && d.is_artboard(*b)).take(BOARDS_MOST).collect();
    let ids = boards.iter().map(|b| d.lasting_id(*b)).collect();
    let to = d.rev();
    let ended = state::now();
    let shot = boards.first().map(|b| {
        let files = tab.files.clone();
        kalka_canvas::Shot::at(&tab.edit.doc, *b, Arc::new(move |f| files.data(f)))
    });
    k.agents.chats.iter_mut().for_each(|c| c.worker.pass_over(from, to));
    let fate = if why.is_some() { Fate::Failed } else { Fate::Done };
    change(k, &a.id, |a| (a.ended, a.fate, a.said, a.seen, a.boards) = (ended, fate, said, seen, ids));
    k.keep_quiet_work(n);
    let to = picture_of(k, &a.id);
    match shot {
        Some(s) => {
            let (tell, coming) = channel();
            let wake = k.waker();
            let draw = move || {
                let px = drawn(s);
                if let Some(px) = &px {
                    let _ = image::save_buffer(&to, px, PICTURE.0, PICTURE.1, image::ColorType::Rgba8);
                }
                let _ = tell.send(px);
                wake()
            };
            let _ = kalka_here::thread::Builder::new().name("daily".into()).stack_size(kalka_canvas::STACK).spawn(draw);
            k.agents.daily.pictures.push(Shown { id: a.id.clone(), ended, coming: Some(coming), picture: None })
        }
        // The one of another day would lie.
        None => _ = kalka_here::fs::remove_file(to),
    }
}

// ---- pictures

fn picture_of(k: &Kalka, id: &str) -> PathBuf {
    k.agents.home.join("daily").join(format!("{id}.png"))
}
/// The top of a frame, as wide as the picture.
fn drawn(s: kalka_canvas::Shot) -> Option<Vec<u8>> {
    let (w, h) = PICTURE;
    let eyes = s.open();
    let r = eyes.seen().first()?.rect;
    if r.w < 1.0 || r.h < 1.0 {
        return None;
    }
    // Drawn at twice the size, then made smaller: letters a pixel high are a grey, not a noise.
    let scale = (w as f32 / r.w).max(h as f32 / r.h) * 2.0;
    let seen = kalka_gfx::Rect::new(r.x, r.y, r.w.min(w as f32 * 2.0 / scale), r.h.min(h as f32 * 2.0 / scale));
    let (pw, ph, px) = eyes.picture(seen, scale);
    let i = image::RgbaImage::from_raw(pw, ph, px)?;
    Some(image::DynamicImage::ImageRgba8(i).resize_exact(w, h, image::imageops::FilterType::Triangle).into_rgba8().into_raw())
}
pub(super) fn picture(k: &Kalka, a: &Automatic) -> Option<Picture> {
    k.agents.daily.pictures.iter().find(|s| s.id == a.id && s.ended == a.ended)?.picture
}
/// Gives the graphics card the pictures of the last results, read from the disk the first time.
pub(crate) fn give(k: &mut Kalka, gpu: &mut Gpu) {
    if !k.is_home() {
        return;
    }
    let made: Vec<(String, i64)> = k.own.prefs.automatic.iter().filter(|a| a.when == When::Daily && !a.boards.is_empty()).map(|a| (a.id.clone(), a.ended)).collect();
    k.agents.daily.pictures.retain(|s| {
        let is_kept = made.iter().any(|m| m.0 == s.id && m.1 == s.ended);
        if let Some(p) = s.picture.filter(|_| !is_kept) {
            gpu.free(p)
        }
        is_kept
    });
    for (id, ended) in made {
        if !k.agents.daily.pictures.iter().any(|s| s.id == id && s.ended == ended) {
            let at = picture_of(k, &id);
            let coming = k.apart(move || image::open(at).ok().filter(|i| (i.width(), i.height()) == PICTURE).map(|i| i.into_rgba8().into_raw()));
            k.agents.daily.pictures.push(Shown { id, ended, coming: Some(coming), picture: None })
        }
    }
    for s in &mut k.agents.daily.pictures {
        match s.coming.as_ref().map(|c| c.try_recv()) {
            Some(Ok(px)) => (s.picture, s.coming) = (px.and_then(|px| gpu.add(PICTURE.0, PICTURE.1, &px)), None),
            Some(Err(TryRecvError::Disconnected)) => s.coming = None,
            _ => {}
        }
    }
}

// ---- going there

/// Shows what an agent made, or its question.
pub(super) fn see(k: &mut Kalka, id: &str) {
    let Some(a) = k.own.prefs.automatic.iter().find(|a| a.id == id).cloned() else { return };
    let mine = k.agents.chats.iter().rev().find(|c| c.auto.as_ref().is_some_and(|x| x.id == a.id));
    let (number, busy) = mine.map_or((0, false), |c| (c.number, c.is_busy()));
    let tab = mine.and_then(|c| k.tabs.iter().position(|t| c.is_of(t)));
    let asks = matches!(stand(k, &a), Stand::Asks(_));
    change(k, id, |a| a.seen = true);
    if let Some(i) = tab {
        k.show_tab(i);
        if asks || busy || a.boards.is_empty() {
            return k.show_agent(number);
        }
    }
    let path = PathBuf::from(if a.place.is_empty() { &a.own } else { &a.place });
    if path.as_os_str().is_empty() {
        return autos::update(k, autos::Msg::AtHome(Some(id.into())));
    }
    k.agents.daily.going = Some((path.clone(), a.boards, Instant::now()));
    if tab.is_none() {
        k.open(&path)
    }
}
fn arrive(k: &mut Kalka) {
    let Some((path, _, since)) = &k.agents.daily.going else { return };
    if since.elapsed() > PATIENCE {
        k.agents.daily.going = None;
        return;
    }
    let here = !k.is_home() && k.tabs.get(k.tab).is_some_and(|t| t.path.as_ref() == Some(path));
    if !here {
        return;
    }
    let Some((_, ids, _)) = k.agents.daily.going.take() else { return };
    let d = &k.now().edit.doc;
    let boards: Vec<_> = ids.iter().filter_map(|i| d.by_kalka_id(i)).filter(|b| d.is_artboard(*b) && !d.has_attr(*b, name::HIDDEN)).collect();
    if !boards.is_empty() {
        super::finished::update(k, super::finished::Msg::See(boards))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_hour_asks_once_and_days_that_went_by_are_not_caught_up() {
        // 2026-12-26 is a Saturday.
        let sat = 20_813;
        assert_eq!((when::date(sat), when::weekday(sat)), ((2026, 12, 26), 5));
        let at = |day: i64, h: i64| when::on_day(day, h * 3600);
        let mut a = Automatic { when: When::Daily, at: 8 * 60, begun: at(sat, 7), ..Default::default() };
        assert!(!is_due(&a, at(sat, 7) + 60));
        assert!(is_due(&a, at(sat, 8)));
        // The app was closed for three days: one time, for the last of them.
        assert_eq!(last(&a, at(sat + 3, 9)), Some(at(sat + 3, 8)));
        a.begun = at(sat + 3, 9);
        assert!(!is_due(&a, at(sat + 4, 7)) && is_due(&a, at(sat + 4, 9)));
        // Working days only.
        a.days = 0b11111;
        assert_eq!((last(&a, at(sat, 9)), next(&a, at(sat, 9))), (Some(at(sat - 1, 8)), Some(at(sat + 2, 8))));
        // One day a week, a minute after its hour, comes back in a week.
        a.days = 1 << 5;
        assert_eq!(next(&a, at(sat, 8)), Some(at(sat + 7, 8)));
        a.days = 0;
        assert!(last(&a, at(sat, 9)).is_none() && next(&a, at(sat, 9)).is_none() && !is_due(&a, at(sat, 9)))
    }

    #[test]
    fn one_window_begins_it_and_its_document_is_its_own() {
        let dir = std::env::temp_dir().join(format!("kalka-daily-{}", kalka_here::run_number()));
        let _ = kalka_here::fs::remove_dir_all(&dir);
        let mut a = Automatic { id: "x".into(), name: "Muse".into(), ..Default::default() };
        let at = |c: Claim| if let Claim::At(p, there) = c { Some((p, there)) } else { None };
        assert_eq!(at(claim(&dir, &a, Some(5))), Some((dir.join("Muse.kalka"), false)));
        assert!(matches!(claim(&dir, &a, Some(5)), Claim::Taken));
        kalka_here::fs::write(dir.join("Muse.kalka"), "").unwrap();
        // It is not the one of this agent, which has none yet.
        assert_eq!(at(claim(&dir, &a, Some(6))), Some((dir.join("Muse 2.kalka"), false)));
        a.own = dir.join("Muse.kalka").to_string_lossy().into();
        assert_eq!(at(claim(&dir, &a, None)), Some((dir.join("Muse.kalka"), true)));
        assert_eq!(kalka_here::fs::read_dir(&dir).unwrap().count(), 2, "one mark is kept");
        a.place = dir.join("gone.kalka").to_string_lossy().into();
        assert!(matches!(claim(&dir, &a, None), Claim::Gone));
        kalka_here::fs::remove_dir_all(dir).unwrap()
    }
}
