// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The libraries of the team: the versions of its storage come to this computer, where all the rest reads
//! them, and those published here go there. A version never changes, so there is nothing to bring together.
use crate::bell::Tone;
use super::{Answer, Books, Name};
use crate::Kalka;
use crate::settings::storage::why;
use crate::words::say;
use kalka_net::{Net, Refused};
use kalka_parts::library::{self, Shelf};
use std::collections::HashSet;

#[derive(Default)]
pub(super) struct Team {
    /// The storage all this is of.
    url: String,
    /// What it has, once it was looked at.
    there: Option<HashSet<Name>>,
    looking: bool,
    /// The libraries on their way.
    going: HashSet<String>,
    pub problem: Option<String>,
}
impl Team {
    /// Whether the storage has these versions of a library; `None` when nobody knows, or they are on their way.
    pub fn has(&self, library: &str, versions: &[library::Info]) -> Option<bool> {
        let there = self.there.as_ref().filter(|_| !self.going.contains(library))?;
        Some(versions.iter().all(|i| there.contains(&(i.library.clone(), i.id.clone()))))
    }
}

/// What a look at the storage gave.
pub(super) struct Seen {
    url: String,
    there: Result<HashSet<Name>, Refused>,
    /// Some versions are new here.
    any: bool,
    /// Why one of them did not come.
    missed: Option<Refused>,
}
/// What became of a library that was sent.
pub(super) struct Sent {
    url: String,
    library: String,
    name: String,
    gone: Vec<Name>,
    problem: Option<Refused>,
}

/// Looks for the versions of the others, and brings those this computer lacks.
pub(super) fn look(k: &mut Kalka) {
    let (store, wake) = (k.storage(), k.wake.clone());
    let b = &mut k.parts.books;
    let Some(store) = store else {
        b.team = Team::default();
        return;
    };
    if b.team.url != store.url {
        b.team = Team { url: store.url.clone(), ..Team::default() }
    }
    let Some(shelf) = b.folder.clone().map(Shelf::new).filter(|_| !b.team.looking) else { return };
    b.team.looking = true;
    b.aside(&wake, move || {
        let (url, net) = (store.url.clone(), Net::new());
        let (mut any, mut missed) = (false, None);
        let there = store.open().and_then(|bucket| {
            let all = bucket.books(&net)?;
            for (library, id) in all.iter().filter(|(l, i)| !shelf.has(l, i)) {
                match bucket.book(&net, library, id) {
                    // A file does not decide which library it is.
                    Ok(file) => any |= library::read_bytes(&file).is_ok_and(|v| (&v.info.library, &v.info.id) == (library, id) && shelf.put(&v).is_ok()),
                    Err(e) => missed = Some(e),
                }
            }
            Ok(all.into_iter().collect())
        });
        Answer::Seen(Seen { url, there, any, missed })
    })
}
pub(super) fn seen(k: &mut Kalka, s: Seen) {
    let team = &mut k.parts.books.team;
    if team.url != s.url {
        // Another storage was set since.
        return;
    }
    team.looking = false;
    let missed = match s.there {
        Ok(there) => {
            // What went there meanwhile is not in the list.
            let gone = team.there.take().unwrap_or_default();
            team.there = Some(&there | &gone);
            s.missed
        }
        Err(e) => Some(e),
    };
    told(k, missed);
    if s.any {
        let wake = k.wake.clone();
        k.parts.books.list(&wake)
    }
}
fn told(k: &mut Kalka, problem: Option<Refused>) {
    if matches!(problem, Some(Refused::Ended)) {
        k.storage_over()
    }
    k.parts.books.team.problem = problem.map(why)
}

/// Sends the versions of a library that the storage lacks.
pub(super) fn send(k: &mut Kalka, library: &str) {
    let (store, wake) = (k.storage(), k.wake.clone());
    let b = &mut k.parts.books;
    let (Some(store), Some(shelf)) = (store, b.folder.clone().map(Shelf::new)) else { return };
    if b.team.url != store.url {
        b.team = Team { url: store.url.clone(), ..Team::default() }
    }
    let Some(all) = b.versions_of(library) else { return };
    let (library, name) = (library.to_string(), all[0].name.clone());
    let there = b.team.there.clone().unwrap_or_default();
    // The oldest first: one never follows a version the others cannot see.
    let todo: Vec<Name> = all.iter().rev().map(|i| (i.library.clone(), i.id.clone())).filter(|n| !there.contains(n)).collect();
    if todo.is_empty() || !b.team.going.insert(library.clone()) {
        return;
    }
    b.aside(&wake, move || {
        let (url, net, mut gone) = (store.url.clone(), Net::new(), vec![]);
        let sent = store.open().and_then(|bucket| {
            for n in todo {
                bucket.keep_book(&net, &n.0, &n.1, shelf.bytes(&n.0, &n.1).map_err(|_| Refused::Failed)?)?;
                gone.push(n)
            }
            Ok(())
        });
        Answer::Sent(Sent { url, library, name, gone, problem: sent.err() })
    })
}
pub(super) fn sent(k: &mut Kalka, s: Sent) {
    let team = &mut k.parts.books.team;
    if team.url != s.url {
        return;
    }
    team.going.remove(&s.library);
    if let Some(there) = &mut team.there {
        there.extend(s.gone)
    }
    let failed = s.problem.is_some();
    told(k, s.problem);
    if failed {
        k.say_and_keep(Tone::Wrong, say("“{0}” is on this computer only: the storage did not take it.", &[&s.name]))
    } else {
        k.say_and_keep(Tone::Done, say("“{0}” is in the storage, for your team", &[&s.name]))
    }
}

impl Books {
    fn versions_of(&self, library: &str) -> Option<&Vec<library::Info>> {
        self.shelf.iter().flatten().find(|v| v[0].library == library)
    }
    /// Whether the storage has all of a library of this computer.
    pub(super) fn is_shared(&self, library: &str) -> Option<bool> {
        self.team.has(library, self.versions_of(library)?)
    }
}
