// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What was read of each document's comments. It is one's own: it stays on this computer.
use kalka_notes::Thread;
use kalka_prefs::Disk;
use serde_json::{Map, Value, json};

const FILE: &str = "comments-read.json";
/// The document read longest ago is forgotten first.
const MOST: usize = 200;

#[derive(Default)]
pub struct Reads {
    /// Each document, the last one read at the end, and when the last message read of a thread was said.
    docs: Vec<(String, Map<String, Value>)>,
}

impl Reads {
    pub fn load(disk: &Disk) -> Reads {
        let all: Vec<Value> = disk.read(FILE).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let one = |v: &Value| Some((v.get("document")?.as_str()?.to_string(), v.get("threads")?.as_object()?.clone()));
        Reads { docs: all.iter().filter_map(one).collect() }
    }
    pub fn at(&self, doc: &str, thread: &str) -> i64 {
        self.docs.iter().find(|d| d.0 == doc).and_then(|d| d.1.get(thread)?.as_i64()).unwrap_or(0)
    }
    /// These were read to their end.
    pub fn read<'t>(&mut self, doc: &str, threads: impl Iterator<Item = &'t Thread>, disk: &Disk) {
        let new: Vec<(String, i64)> = threads.filter(|t| t.latest() > self.at(doc, &t.id)).map(|t| (t.id.clone(), t.latest())).collect();
        if new.is_empty() {
            return;
        }
        let was = self.docs.iter().position(|d| d.0 == doc).map(|i| self.docs.remove(i).1);
        let mut m = was.unwrap_or_default();
        m.extend(new.into_iter().map(|(id, at)| (id, at.into())));
        self.docs.push((doc.into(), m));
        self.docs.drain(..self.docs.len().saturating_sub(MOST));
        // A document without a file yet has no name to find it by at the next launch.
        let kept = self.docs.iter().filter(|d| !d.0.starts_with("tab:")).map(|(d, m)| json!({ "document": d, "threads": m }));
        disk.write(FILE, Value::Array(kept.collect()).to_string().into_bytes())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_notes::{Anchor, Author, Message};

    #[test]
    fn what_was_read_is_there_at_the_next_launch() {
        let folder = std::env::temp_dir().join(format!("kalka-reads-{}", kalka_here::run_number()));
        kalka_here::fs::create_dir_all(&folder).unwrap();
        let t = |id: &str, at| Thread::new(id.into(), Anchor::default(), Message::new("m".into(), Author::default(), "x", at));
        let own = kalka_prefs::Own::open(folder.clone(), 0, std::sync::Arc::new(|| {}));
        let mut r = Reads::load(&own.disk);
        r.read("tab:1", [&t("a", 5)].into_iter(), &own.disk);
        for i in 0..MOST + 1 {
            r.read(&format!("/{i}"), [&t("a", 5)].into_iter(), &own.disk)
        }
        r.read("/200", [&t("a", 3), &t("b", 9)].into_iter(), &own.disk);
        drop(own);
        let own = kalka_prefs::Own::open(folder.clone(), 0, std::sync::Arc::new(|| {}));
        let r = Reads::load(&own.disk);
        assert_eq!((r.at("/200", "a"), r.at("/200", "b"), r.at("/0", "a"), r.at("tab:1", "a")), (5, 9, 0, 0));
        drop(own);
        kalka_here::fs::remove_dir_all(folder).unwrap()
    }
}
