// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The documents of the storage the team shares.
use super::server::note;
use super::{Msg, msg};
use crate::settings::storage::why;
use crate::{Kalka, t};
use kalka_net::{Names, Net, Refused, Stored};
use kalka_ui::Ui;
use std::sync::mpsc::{Receiver, TryRecvError};

type Told = (Names, Result<Vec<Stored>, Refused>);

#[derive(Default)]
pub struct State {
    /// The storage these are of.
    url: String,
    /// `None` until it answered once.
    documents: Option<Vec<Stored>>,
    names: Names,
    problem: Option<String>,
    busy: Option<(String, Receiver<Told>)>,
    /// Asked for while it was busy.
    again: bool,
}
impl State {
    /// The documents of the storage at this address.
    pub fn of(&self, url: &str) -> &[Stored] {
        self.documents.as_deref().filter(|_| self.url == url).unwrap_or_default()
    }
}

/// Asks for what the storage has.
pub(super) fn look(k: &mut Kalka) {
    let Some(store) = k.storage() else { return };
    let s = &mut k.home.storage;
    if s.busy.is_some() {
        s.again = true;
        return;
    }
    if s.url != store.url {
        *s = State { url: store.url.clone(), ..State::default() }
    }
    let (url, mut names) = (store.url.clone(), std::mem::take(&mut s.names));
    k.looked_at(&url);
    let told = k.apart(move || {
        let all = store.open().and_then(|b| b.documents(&Net::new(), &mut names));
        (names, all)
    });
    k.home.storage.busy = Some((url, told))
}

pub(super) fn woken(k: &mut Kalka) {
    let told = match k.home.storage.busy.as_ref().map(|b| b.1.try_recv()) {
        None | Some(Err(TryRecvError::Empty)) => return,
        // The thread broke.
        Some(Err(_)) => (Names::new(), Err(Refused::Failed)),
        Some(Ok(told)) => told,
    };
    let Some((url, _)) = k.home.storage.busy.take() else { return };
    let (names, all) = told;
    // Another storage may have been set since.
    if k.storage().is_some_and(|s| s.url == url) {
        k.home.storage.names = names;
        match all {
            Ok(all) => {
                k.follow(&url, &all.iter().map(|d| (d.id.as_str(), d.mark)).collect::<Vec<_>>());
                (k.home.storage.documents, k.home.storage.problem) = (Some(all), None);
                if k.is_home() {
                    k.fill_shelf()
                }
            }
            Err(Refused::Ended) => k.storage_over(),
            Err(e) => k.home.storage.problem = Some(why(e)),
        }
    } else {
        k.home.storage.again = true
    }
    if std::mem::take(&mut k.home.storage.again) {
        look(k)
    }
}

/// What stands in the place of the documents: why there are none. `false` when there are some.
pub(super) fn instead<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) -> bool {
    let s = &k.home.storage;
    let Some(store) = k.storage() else {
        let more = t("Keep your team’s files in a bucket at AWS, Cloudflare or Backblaze, or on your own server.");
        note(ui, wide, t("No shared storage yet"), more, Some((t("Set up storage"), msg(Msg::SetStorage))));
        return true;
    };
    let known = s.documents.as_ref().filter(|_| s.url == store.url);
    if let Some(p) = &s.problem {
        note(ui, wide, p, "", Some((t("Try again"), msg(Msg::LookStored))));
        if known.is_none() {
            return true;
        }
        ui.space(20.0)
    }
    match known.map(Vec::is_empty) {
        None => note(ui, wide, t("Looking…"), "", None),
        Some(true) => note(ui, wide, t("No files in this storage yet"), t("Save a document there from the menu File, and your team finds it here."), None),
        Some(false) => return false,
    }
    true
}
