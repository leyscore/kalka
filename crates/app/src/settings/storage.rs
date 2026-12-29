// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Shared storage: the bucket where the team's files are, and the panel that sets it.
use super::bricks::{field, hint, icon_word, line_button, side_and};
use super::key_window::Hidden;
use super::msg;
use crate::{Kalka, t};
use kalka_net::{Bucket, Net, Refused, Verb};
use kalka_prefs::base_of;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Key, Mods, Ui, bx, txt};
use std::sync::mpsc::Receiver;

/// What its key is kept under: the key's name, a line break, and its secret.
const KEY: &str = "storage";
/// Where the official app keeps the files, and what marks the place as Kalka's.
const FOLDER: &str = "kalka_storage/canvases/";
const MARKER: &str = "kalka_storage/.kalka-namespace";

#[derive(Clone, Debug)]
pub enum Msg {
    Open,
    Close,
    /// One of the five fields.
    Type(usize, Hidden),
    Try,
    Save,
    Forget,
}
fn on(m: Msg) -> crate::Msg {
    msg(super::Msg::Storage(m))
}

const FIELDS: [&str; 5] = ["Endpoint", "Bucket", "Region", "Access key ID", "Secret access key"];

pub struct Window {
    typed: [Hidden; 5],
    wrong: Option<(usize, &'static str)>,
    /// What the last try or the system's store said, and whether it is good.
    said: Option<(bool, String)>,
    trying: Option<(Net, Receiver<Result<(), String>>)>,
    /// The key is being written or forgotten; then the place is this.
    busy: Option<([String; 3], Receiver<Result<(), String>>)>,
    /// What waits for the storage.
    then: Option<crate::Msg>,
}
impl Drop for Window {
    fn drop(&mut self) {
        self.stop()
    }
}
impl Window {
    fn stop(&mut self) {
        if let Some((net, _)) = self.trying.take() {
            kalka_here::thread::spawn(move || net.stop());
        }
    }
    /// The place as it is written, and its key when one is typed.
    fn made(&self, there: bool) -> Result<([String; 3], Option<String>), (usize, &'static str)> {
        const EMPTY: &str = "This field can’t be empty.";
        let [address, bucket, region, id, secret] = self.typed.each_ref().map(|h| h.0.trim());
        if address.is_empty() {
            return Err((0, EMPTY));
        }
        base_of(address).ok_or((0, "The address starts with https:// or http://, and holds no name or password."))?;
        let address = if address.contains("://") { address.to_string() } else { format!("https://{address}") };
        if bucket.is_empty() {
            return Err((1, EMPTY));
        }
        for (i, s) in [(1, bucket), (3, id), (4, secret)] {
            if s.contains(|c: char| c.is_whitespace() || c.is_control()) {
                return Err((i, "There is a space or a line break in it."));
            }
        }
        // The two halves of a key go together.
        let key = match (id.is_empty(), secret.is_empty()) {
            (true, true) if there => None,
            (true, _) => return Err((3, EMPTY)),
            (_, true) => return Err((4, EMPTY)),
            _ => Some(format!("{id}\n{secret}")),
        };
        Ok(([address.trim_end_matches('/').into(), bucket.into(), region.into()], key))
    }
}

/// The storage that is set, before its key is read.
#[derive(Clone)]
pub(crate) struct Store {
    /// Says which one it is: no server has such an address.
    pub url: String,
    place: [String; 3],
    secrets: crate::secrets::Secrets,
}
impl Store {
    /// Reads the key. It waits: from a thread of your own.
    pub fn open(&self) -> Result<Bucket, Refused> {
        let key = self.secrets.read(KEY).ok().flatten().ok_or(Refused::Ended)?;
        Ok(bucket(self.place.clone(), &key))
    }
}
/// Whether this is the address of a storage, by its [`Store::url`].
pub(crate) fn is_one(url: &str) -> bool {
    url.starts_with("s3+")
}
pub(crate) fn why(r: Refused) -> String {
    let words = match r {
        Refused::Ended => "Type the key again: your computer no longer has it.",
        Refused::NotAllowed => "The storage turned the key down. Look at it, and at what it may do.",
        Refused::NotThere => "There is no such bucket at this address.",
        Refused::Large => "This file is too large for the storage.",
        Refused::Net(kalka_net::Error::Away(_) | kalka_net::Error::Late(_)) => "Can’t reach the storage. Check its address and your connection.",
        Refused::Net(e) => return crate::words::why(&e.to_string()),
        _ => "The storage could not do this. Try again in a moment.",
    };
    t(words).into()
}

impl Kalka {
    pub(crate) fn has_storage(&self) -> bool {
        !self.own.prefs.storage.is_empty() && self.has_key(KEY)
    }
    /// The computer no longer has its key: the next thing that needs it asks for it.
    pub(crate) fn storage_over(&mut self) {
        self.own.prefs.set(|p| p.keys.retain(|n| n != KEY))
    }
    pub(crate) fn storage(&self) -> Option<Store> {
        let p = &self.own.prefs;
        self.has_storage().then(|| Store {
            url: format!("s3+{}/{}", p.storage, p.storage_bucket),
            place: [p.storage.clone(), p.storage_bucket.clone(), p.storage_region.clone()],
            secrets: self.secrets.clone(),
        })
    }
}
/// Opens the panel, over what the person was doing unless they are in the settings. `then` is done once a
/// storage is set.
pub(crate) fn open(k: &mut Kalka, then: Option<crate::Msg>) {
    let p = &k.own.prefs;
    let typed = [p.storage.clone(), p.storage_bucket.clone(), p.storage_region.clone(), String::new(), String::new()].map(Hidden);
    k.pop = None;
    // Asked twice, what was typed stays.
    if let Some(w) = &mut k.settings.storage {
        w.then = then.or(w.then.take());
        return;
    }
    k.settings.storage = Some(Window { typed, wrong: None, said: None, trying: None, busy: None, then })
}
fn bucket([address, name, region]: [String; 3], key: &str) -> Bucket {
    let (key, secret) = key.split_once('\n').unwrap_or_default();
    Bucket { address, name, region, key: key.into(), secret: secret.into() }
}

pub fn update(k: &mut Kalka, m: Msg) {
    if let Msg::Open = m {
        return open(k, None);
    }
    let there = k.has_storage();
    let Some(w) = k.settings.storage.as_mut().filter(|w| w.busy.is_none()) else { return };
    match m {
        Msg::Open => {}
        Msg::Close => k.settings.storage = None,
        Msg::Type(i, s) => {
            w.stop();
            (w.typed[i], w.wrong, w.said) = (s, None, None)
        }
        Msg::Forget => keep(k, Default::default(), Some(None)),
        Msg::Try | Msg::Save => match w.made(there) {
            Err(e) => w.wrong = Some(e),
            Ok((place, key)) if matches!(m, Msg::Save) => keep(k, place, key.map(Some)),
            Ok((place, key)) => {
                let (secrets, net) = (k.secrets.clone(), Net::new());
                let mine = net.clone();
                let told = k.apart(move || {
                    let key = match key {
                        Some(key) => key,
                        None => secrets.read(KEY).map_err(|e| e.to_string())?.ok_or_else(|| t("Type the key again: your computer no longer has it.").to_string())?,
                    };
                    attempt(&mine, &bucket(place, &key))
                });
                if let Some(w) = &mut k.settings.storage {
                    w.stop();
                    (w.trying, w.said, w.wrong) = (Some((net, told)), None, None)
                }
            }
        },
    }
}
/// Sets the place once its key is written: `None` leaves the key that is there, `Some(None)` forgets it.
fn keep(k: &mut Kalka, place: [String; 3], key: Option<Option<String>>) {
    let secrets = k.secrets.clone();
    let told = k.apart(move || key.map_or(Ok(()), |key| secrets.write(KEY, key.as_deref())).map_err(|e| e.to_string()));
    if let Some(w) = &mut k.settings.storage {
        w.stop();
        (w.busy, w.wrong, w.said) = (Some((place, told)), None, None)
    }
}

/// Whether files can be read and written there. It leaves a mark, as the official app does.
fn attempt(net: &Net, b: &Bucket) -> Result<(), String> {
    let ask = |verb: Verb, object: &str, query: &[(&str, &str)], body: &[u8]| {
        let a = net.send(b.ask(verb, object, query, body.to_vec())).map_err(|e| e.to_string())?;
        let status = a.status();
        let said = a.bytes(4 << 20).map_err(|e| e.to_string())?;
        Ok::<_, String>((status, String::from_utf8_lossy(&said).into_owned()))
    };
    let refused = |(status, said): (u16, String)| match within(&said, "Message") {
        Some(why) => why.to_string(),
        None => crate::words::say("The storage refused with the status {0}.", &[&status]),
    };
    let (status, said) = ask(Verb::GET, MARKER, &[], b"")?;
    match status {
        200 => {}
        404 if within(&said, "Code") != Some("NoSuchBucket") => {
            let (status, said) = ask(Verb::PUT, MARKER, &[], br#"{"app":"kalka","version":1}"#)?;
            match status {
                200..300 => {}
                401 | 403 => return Err(t("The storage answers, but nothing can be written there. Look at the bucket’s name and at what this key may do.").into()),
                _ => return Err(refused((status, said))),
            }
        }
        _ => return Err(refused((status, said))),
    }
    match ask(Verb::GET, "", &[("list-type", "2"), ("max-keys", "1"), ("prefix", FOLDER)], b"")? {
        (200, _) => Ok(()),
        a => Err(refused(a)),
    }
}
/// What is in the first element of this name.
fn within<'s>(xml: &'s str, name: &str) -> Option<&'s str> {
    let from = xml.find(&format!("<{name}>"))? + name.len() + 2;
    let end = xml[from..].find(&format!("</{name}>"))?;
    Some(&xml[from..from + end]).filter(|s| !s.is_empty())
}

/// Gives back what waited for a storage, once there is one.
pub fn woken(k: &mut Kalka) -> Option<crate::Msg> {
    let w = k.settings.storage.as_mut()?;
    if let Some(r) = w.trying.as_ref().and_then(|t| t.1.try_recv().ok()) {
        w.trying = None;
        w.said = Some(match r {
            Ok(()) => (true, t("Connected. Files can be read and written there.").into()),
            Err(e) => (false, crate::words::why(&e)),
        })
    }
    let r = w.busy.as_ref().and_then(|b| b.1.try_recv().ok())?;
    let (place, _) = w.busy.take()?;
    if let Err(e) = r {
        w.said = Some((false, e));
        return None;
    }
    let then = w.then.take().filter(|_| !place[0].is_empty());
    k.settings.storage = None;
    k.own.prefs.set(|p| {
        p.keys.retain(|n| n != KEY);
        if !place[0].is_empty() {
            p.keys.push(KEY.into())
        }
        [p.storage, p.storage_bucket, p.storage_region] = place
    });
    then
}

/// The storage among the places files are shared from.
pub fn entry_of_it<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let there = k.has_storage();
    let p = &k.own.prefs;
    let (name, about) = if there { (kind(&p.storage), p.storage_bucket.as_str()) } else { (t("Shared storage"), t("A bucket at AWS, Cloudflare, Backblaze, or on your own server")) };
    let end = |ui: &mut Ui<'a, crate::Msg>| {
        if there {
            ui.icon(Icon::Tick, 14.0, WORKS);
        } else {
            line_button(ui, "set", "Connect", super::Msg::Storage(Msg::Open));
        }
        ui.icon(Icon::Chevron, 14.0, INK_MUTED);
    };
    super::links::entry(ui, "storage", |ui| super::links::sign(ui, Icon::Cloud, 40.0), name, about, None, k.settings.storage.is_some(), end, Some(on(Msg::Open)))
}
/// The service, by its address.
fn kind(address: &str) -> &'static str {
    let has = |s: &str| address.contains(s);
    match () {
        () if has(".r2.cloudflarestorage.com") => "Cloudflare R2",
        () if has(".amazonaws.com") => "Amazon S3",
        () if has(".backblazeb2.com") => "Backblaze B2",
        () => "S3 storage",
    }
}

pub fn panel<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(w) = &k.settings.storage else { return };
    let there = k.has_storage();
    let foot = |ui: &mut Ui<'a, crate::Msg>| {
        line_button(ui, "try", if w.trying.is_some() { "Testing…" } else { "Test connection" }, super::Msg::Storage(Msg::Try));
        ui.push();
        ui.text_button("save", t(if w.busy.is_some() { "Saving…" } else { "Save" }), true, on(Msg::Save));
    };
    side_and(ui, t("Shared storage"), on(Msg::Close), foot, |ui| {
        for (i, name) in FIELDS.iter().enumerate() {
            ui.col(*name, bx().fill_w().gap(6.0), |ui| {
                ui.text(t(name), txt(13.0).medium().line(18.0));
                let f = match i {
                    0 => hint("https://s3.example.com").auto(),
                    2 => hint(t("Automatic")),
                    3 | 4 if there => hint(t("There is one already. What you type here replaces it.")).secret(),
                    4 => hint("").secret(),
                    _ => hint(""),
                };
                field(ui, "f", &w.typed[i].0, f, 0.0, move |s| super::Msg::Storage(Msg::Type(i, Hidden(s))), true).on_key(Key::Enter, Mods::NONE, on(Msg::Save));
                if let Some((_, why)) = w.wrong.filter(|o| o.0 == i) {
                    ui.text(t(why), txt(12.0).color(DANGER).line(17.0).wrap().fill());
                }
            });
        }
        ui.text(t("The key is kept by your computer, with its own passwords. It is never sent, only used to sign."), txt(12.0).color(INK_MUTED).line(17.0).wrap().fill());
        if there {
            ui.row("links", bx().fill_w(), |ui| icon_word(ui, Icon::Trash, "Forget this storage", DANGER, on(Msg::Forget)));
        }
        if let Some((good, words)) = &w.said {
            ui.row("said", bx().fill_w().gap(6.0), |ui| {
                if *good {
                    ui.icon(Icon::Tick, 14.0, ACCENT_TEXT);
                }
                ui.text(words, txt(13.0).color(if *good { INK } else { DANGER }).line(18.0).wrap().fill());
            });
        }
    })
}
