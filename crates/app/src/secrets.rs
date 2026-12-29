// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The person's keys for services. They are in the system's store, and only their names are in the
//! settings, so that a page can say which there are without asking the system to open its store.
use kalka_sys::keys;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

/// Where keys are. Everything here waits, and the system may ask the person something: from a thread of
/// your own.
#[derive(Clone, Default)]
pub struct Secrets(Place);

#[derive(Clone)]
enum Place {
    System,
    /// Lost when the app ends: for tests, which must not touch the person's own store.
    Here(Arc<Mutex<HashMap<String, String>>>),
}
impl Default for Place {
    fn default() -> Place {
        Place::Here(Default::default())
    }
}

impl Secrets {
    pub fn system() -> Secrets {
        Secrets(Place::System)
    }
    pub fn read(&self, name: &str) -> Result<Option<String>, keys::Error> {
        match &self.0 {
            Place::System => keys::read(name),
            Place::Here(m) => Ok(m.lock().ok().and_then(|m| m.get(name).cloned())),
        }
    }
    /// Keeps a key, or forgets it when there is none.
    pub fn write(&self, name: &str, key: Option<&str>) -> Result<(), keys::Error> {
        match (&self.0, key) {
            (Place::System, Some(k)) => keys::write(name, k),
            (Place::System, None) => keys::remove(name),
            (Place::Here(m), k) => {
                if let Ok(mut m) = m.lock() {
                    match k {
                        Some(k) => m.insert(name.into(), k.into()),
                        None => m.remove(name),
                    };
                }
                Ok(())
            }
        }
    }
}
