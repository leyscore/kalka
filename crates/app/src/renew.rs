// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Kalka's own new versions: looked for while one works, fetched beside the app, and put in its place when it closes,
//! or at once when the person asks. The work itself is in `kalka_renew`.
use crate::bell::Tone;
use crate::settings::bricks::{line_button, part, row_of, switch};
use crate::words::say;
use crate::{Kalka, t};
use kalka_net::Net;
use kalka_renew::{New, Place, Why};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Ui, bx};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::Receiver;
use kalka_here::Instant;
use std::time::Duration;

/// Left to the start of the app, which has better to do.
const FIRST: Duration = Duration::from_secs(8);
const EACH: Duration = Duration::from_secs(6 * 3600);

/// Where new versions come from. Tests give their own.
#[derive(Clone)]
pub struct Source {
    pub feed: String,
    pub key: String,
    /// None: this copy cannot be replaced where it is.
    pub place: Option<Place>,
    pub now: String,
}

#[derive(Default)]
enum At {
    /// Nothing newer, as far as is known.
    #[default]
    Rest,
    Looking,
    /// On its way: how much came, of how much.
    Coming(String, Arc<AtomicU64>, u64),
    /// Beside the app, whole.
    Ready(String),
    /// To be had by hand.
    Elsewhere(String),
    Failed(String),
}

#[derive(Default)]
pub struct State {
    /// None for a copy that was not made to be given: it looks nowhere.
    source: Option<Source>,
    at: At,
    /// When it looked last, and whether it found the way.
    looked: Option<Instant>,
    next: Option<Instant>,
    found: Option<Receiver<Result<Option<New>, Why>>>,
    fetched: Option<Receiver<Result<(), Why>>>,
    /// The app starts again once it is closed.
    again: bool,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Look,
    /// Fetches the one that was found.
    Fetch,
    /// Closes, puts it in place and opens it.
    Restart,
}

impl Kalka {
    /// Follows the versions of this place from now on.
    pub fn renew_from(&mut self, s: Source) {
        if let Some(v) = s.place.as_ref().and_then(|p| p.tidy(&s.now)) {
            self.renew.at = At::Ready(v)
        }
        self.renew.next = Some(Instant::now() + FIRST);
        self.renew.source = Some(s)
    }
    /// The version that waits for the app to close.
    pub fn new_version(&self) -> Option<&str> {
        match &self.renew.at {
            At::Ready(v) => Some(v),
            _ => None,
        }
    }
}

/// For the app people have, when its makers left the key that checks what comes.
pub(crate) fn source() -> Option<Source> {
    let key = kalka_renew::KEY.trim();
    (!key.is_empty()).then(|| Source { feed: kalka_renew::FEED.into(), key: key.into(), place: Place::of_this_app(), now: crate::VERSION.into() })
}

fn look(k: &mut Kalka) {
    let r = &mut k.renew;
    r.next = Some(Instant::now() + EACH);
    let Some(s) = r.source.clone().filter(|_| !matches!(r.at, At::Looking | At::Coming(..) | At::Ready(_))) else { return };
    k.renew.at = At::Looking;
    k.renew.found = Some(k.apart(move || kalka_renew::look(&Net::new(), &s.feed, &s.key, &s.now)))
}

fn fetch(k: &mut Kalka, new: New) {
    let place = k.renew.source.as_ref().and_then(|s| s.place.clone());
    let (Some(place), Some(p)) = (place, &new.package) else {
        k.renew.at = At::Elsewhere(new.version);
        return;
    };
    let came = Arc::new(AtomicU64::new(0));
    k.renew.at = At::Coming(new.version.clone(), came.clone(), p.size);
    k.renew.fetched = Some(k.apart(move || kalka_renew::fetch(&Net::new(), &new, &place, &came)))
}

/// Looks when it is time. Gives the seconds until something is to be done or shown.
pub(crate) fn tend(k: &mut Kalka) -> Option<f32> {
    // What comes is counted on the page.
    if matches!(k.renew.at, At::Coming(..)) && k.settings.is_open() {
        return Some(0.2);
    }
    let left = k.renew.next?.saturating_duration_since(Instant::now());
    if !left.is_zero() {
        return Some(left.as_secs_f32() + 0.01);
    }
    if k.own.prefs.renews { look(k) } else { k.renew.next = Some(Instant::now() + EACH) }
    Some(EACH.as_secs_f32())
}

pub(crate) fn woken(k: &mut Kalka) {
    if let Some(found) = k.renew.found.as_ref().and_then(|f| f.try_recv().ok()) {
        k.renew.found = None;
        match found {
            Ok(None) => (k.renew.at, k.renew.looked) = (At::Rest, Some(Instant::now())),
            Ok(Some(new)) => {
                k.renew.looked = Some(Instant::now());
                fetch(k, new)
            }
            Err(why) => failed(k, "The versions of Kalka could not be asked", why),
        }
    }
    if let Some(done) = k.renew.fetched.as_ref().and_then(|f| f.try_recv().ok()) {
        k.renew.fetched = None;
        let At::Coming(v, ..) = std::mem::take(&mut k.renew.at) else { return };
        match done {
            Ok(()) => {
                k.log("App", "A new version is ready", &v, false);
                k.say_and_keep(Tone::Done, say("Kalka {0} is ready. It is put in place when you close the app.", &[&v]));
                k.renew.at = At::Ready(v)
            }
            Err(Why::Locked) => k.renew.at = At::Elsewhere(v),
            // It is there in a moment.
            Err(Why::Busy) => k.renew.next = Some(Instant::now() + Duration::from_secs(120)),
            Err(why) => failed(k, "A new version did not come", why),
        }
    }
}
/// Only the page of the settings says it: nobody asked for anything.
fn failed(k: &mut Kalka, label: &str, why: Why) {
    k.log("App", label, &why.to_string(), true);
    k.renew.at = At::Failed(match why {
        Why::Net(e) => crate::words::why(&e.to_string()),
        Why::Seal => t("What came is not a version of Kalka we signed. It was thrown away.").into(),
        other => other.to_string(),
    })
}

pub(crate) fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Look => look(k),
        Msg::Fetch => {
            k.renew.at = At::Rest;
            look(k)
        }
        Msg::Restart => {
            k.renew.again = true;
            // It stays when something would be lost, and has said what.
            if k.finish() {
                put(k);
                cx.quit()
            } else {
                k.renew.again = false
            }
        }
    }
}

/// The app is closing, and nothing more is written.
pub(crate) fn put(k: &mut Kalka) {
    let (At::Ready(v), Some(place)) = (&k.renew.at, k.renew.source.as_ref().and_then(|s| s.place.as_ref())) else { return };
    let v = v.clone();
    let done = place.put();
    // It opens again all the same: the old one is still there.
    if k.renew.again
        && let Err(e) = place.open()
    {
        k.log("App", "Kalka did not open again", &e.to_string(), true)
    }
    match done {
        Ok(()) => k.log("App", "A new version was put in place", &v, false),
        Err(e) => k.log("App", "A new version could not be put in place", &e.to_string(), true),
    }
    k.renew.at = At::Rest
}

fn on(m: Msg) -> crate::settings::Msg {
    crate::settings::Msg::Renew(m)
}
/// Which version this is and what comes next, on the page of the activity.
pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let r = &k.renew;
    part(ui, "Version", "", |ui| {
        let about = match &r.at {
            _ if r.source.is_none() => t("This copy does not update itself: a new version is downloaded by hand.").to_string(),
            At::Rest if r.looked.is_some() => t("You have the last version").into(),
            At::Rest => String::new(),
            At::Looking => t("Looking for a new version…").into(),
            At::Coming(v, came, size) => say("Version {0} is coming, {1} %", &[v, &(came.load(Ordering::Relaxed) * 100 / size.max(&1))]),
            At::Ready(v) => say("Version {0} is ready. It is put in place when you close the app.", &[v]),
            At::Elsewhere(v) => say("Version {0} is out. Kalka cannot replace itself where it is: download it by hand.", &[v]),
            At::Failed(why) => why.clone(),
        };
        row_of(ui, &format!("Kalka {}", crate::VERSION), &about, |ui| {
            ui.row("acts", bx().mid().gap(8.0), |ui| {
                line_button(ui, "notes", "Full release notes", crate::settings::Msg::Web("https://kalka.design/changelog"));
                match &r.at {
                    _ if r.source.is_none() => {}
                    At::Rest => _ = line_button(ui, "look", "Look for a new version", on(Msg::Look)),
                    At::Failed(_) => _ = line_button(ui, "again", "Try again", on(Msg::Fetch)),
                    At::Ready(_) => _ = ui.text_button("restart", t("Restart now"), true, crate::Msg::Settings(on(Msg::Restart))),
                    At::Elsewhere(_) => _ = ui.text_button("get", t("Download"), true, crate::Msg::Settings(crate::settings::Msg::Web(kalka_renew::PAGE))),
                    At::Looking | At::Coming(..) => {}
                }
            });
        });
        if let At::Coming(_, came, size) = &r.at {
            let part = came.load(Ordering::Relaxed) as f32 / *size.max(&1) as f32;
            ui.paint("bar", bx().fill_w().h(4.0), move |p, r| {
                let w = r.w - crate::settings::bricks::HANGS * 2.0;
                let at = |w: f32| kalka_ui::Rect::new(r.x + crate::settings::bricks::HANGS, r.y, w, r.h);
                p.round(at(w), 2.0, FIELD);
                p.round(at((w * part.clamp(0.0, 1.0)).max(4.0)), 2.0, ACCENT)
            });
        }
        if r.source.is_some() {
            switch(ui, "Update by itself", "New versions come while you work.", k.own.prefs.renews, crate::settings::Msg::Flip(|p| &mut p.renews))
        }
    });
}
